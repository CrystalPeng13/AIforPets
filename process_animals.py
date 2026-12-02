import json
import mimetypes
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen


API_URL = "https://data.moa.gov.tw/Service/OpenData/TransService.aspx?UnitId=QcbUEzN6E6DL&IsTransData=1"
OUT_JSON = Path("animal_data_150.json")
IMAGE_DIR = Path("animal_images")
REMOVE_FIELDS = {
    "animal_area_pkid",
    "animal_shelter_pkid",
    "animal_place",
    "animal_title",
    "animal_status",
    "animal_caption",
    "animal_closeddate",
    "animal_update",
    "album_update",
    "cDate",
}


def fetch_json(url: str):
    req = Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urlopen(req, timeout=60) as response:
        return json.loads(response.read().decode("utf-8-sig"))


def safe_filename(value: str) -> str:
    value = str(value or "").strip()
    value = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", value)
    return value or "unknown"


def extension_for(url: str, content_type: str = "") -> str:
    suffix = Path(urlparse(url).path).suffix.lower()
    if suffix in {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tif", ".tiff"}:
        return suffix
    ext = mimetypes.guess_extension(content_type.split(";", 1)[0].strip())
    return ext or ".img"


def main():
    print("Fetching source data...", flush=True)
    records = fetch_json(API_URL)
    if not isinstance(records, list):
        raise ValueError(f"Expected a JSON array, got {type(records).__name__}")

    filtered = [
        record
        for record in records
        if isinstance(record, dict)
        and isinstance(record.get("animal_remark"), str)
        and record["animal_remark"].strip()
    ]
    # Only retain records that also have an image URL, so every selected record
    # can be paired with a downloaded image.
    eligible = [record for record in filtered if str(record.get("album_file") or "").strip()]
    selected = eligible[:150]
    IMAGE_DIR.mkdir(parents=True, exist_ok=True)

    output = [{k: v for k, v in record.items() if k not in REMOVE_FIELDS} for record in selected]
    used_names = set()
    jobs = []
    failed = []
    for record in selected:
        image_url = str(record.get("album_file") or "").strip()
        if not image_url:
            failed.append({"animal_subid": record.get("animal_subid"), "reason": "empty album_file"})
            continue
        base = safe_filename(record.get("animal_subid"))
        candidate = base
        n = 2
        while candidate.lower() in used_names:
            candidate = f"{base}_{n}"
            n += 1
        used_names.add(candidate.lower())
        existing = list(IMAGE_DIR.glob(candidate + ".*"))
        if existing:
            continue
        jobs.append((record.get("animal_subid"), image_url, candidate))

    def download(job):
        subid, image_url, candidate = job
        req = Request(image_url, headers={"User-Agent": "Mozilla/5.0"})
        with urlopen(req, timeout=20) as response:
            content_type = response.headers.get("Content-Type", "")
            data = response.read()
        path = IMAGE_DIR / f"{candidate}{extension_for(image_url, content_type)}"
        path.write_bytes(data)
        return subid

    downloaded = 0
    print(f"Downloading {len(jobs)} missing images ({len(selected) - len(jobs) - len(failed)} already present)...", flush=True)
    with ThreadPoolExecutor(max_workers=16) as pool:
        futures = {pool.submit(download, job): job for job in jobs}
        for future in as_completed(futures):
            job = futures[future]
            try:
                future.result()
                downloaded += 1
            except Exception as exc:
                failed.append({"animal_subid": job[0], "url": job[1], "reason": str(exc)})

    OUT_JSON.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    report = {
        "source_records": len(records),
        "remark_nonempty_records": len(filtered),
        "remark_and_image_records": len(eligible),
        "selected_records": len(selected),
        "images_downloaded": downloaded,
        "images_failed": len(failed),
        "failed_images": failed,
        "output_json": str(OUT_JSON),
        "image_directory": str(IMAGE_DIR),
    }
    Path("animal_processing_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
