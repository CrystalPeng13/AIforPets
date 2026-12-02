from pathlib import Path
from unittest.mock import patch
from playwright.sync_api import sync_playwright
import server, json, threading, urllib.request, urllib.error
checks=[]
def check(name, value): checks.append({'name':name,'pass':bool(value)})
def rejects(data,remark):
    try:server.validate(data,remark);return False
    except ValueError:return True
row={'key':'social','value':True,'evidence':'親人'}
check('後端合法逐字證據',server.validate({'features':[row]},'親人')==[row])
check('拒絕虛構引文',rejects({'features':[row]},'未知'))
check('拒絕重複',rejects({'features':[row,row]},'親人'))
check('拒絕布林當數字',rejects({'features':[{'key':'alone','value':True,'evidence':'親人'}]},'親人'))
check('拒絕非有限數字',rejects({'features':[{'key':'alone','value':float('nan'),'evidence':'親人'}]},'親人'))
check('拒絕額外欄位',rejects({'features':[row],'extra':0},'親人'))
response={'candidates':[{'finishReason':'STOP','content':{'parts':[{'text':'thinking','thought':True},{'text':json.dumps({'features':[row]},ensure_ascii=False)}]}}]}
check('忽略模型思考片段',server.parse_response(response,'親人')==[row])
try:server.parse_response({'candidates':[{'finishReason':'MAX_TOKENS'}]},'親人');check('截斷輸出拒絕',False)
except server.ApiError:check('截斷輸出拒絕',True)
check('模型輸入只含備註',json.loads(server.request_body('親人')['contents'][0]['parts'][0]['text'])=={'remark':'親人'})
# Real local HTTP server; no actual external request. Mock the upstream HTTP response.
http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler); threading.Thread(target=http.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{http.server_port}'
def send(data,headers):
    req=urllib.request.Request(url+'/api/extract',data=json.dumps(data).encode(),headers=headers,method='POST')
    try:
        with urllib.request.urlopen(req) as r:return r.status,json.load(r)
    except urllib.error.HTTPError as e:return e.code,json.load(e)
headers={'Origin':url,'X-Matching-Request':'1','Content-Type':'application/json'}
check('拒絕跨來源',send({'remark':'親人'},{**headers,'Origin':'https://other.example'})[0]==403)
check('拒絕額外輸入',send({'remark':'親人','owner':'private'},headers)[0]==400)
with patch.object(server,'KEY',''):
    check('無金鑰明確錯誤',send({'remark':'親人'},headers)[0]==503)
class Fake:
    def __enter__(self):return self
    def __exit__(self,*a):pass
    def read(self,*a):return json.dumps(response).encode()
with patch.object(server,'KEY','fake-key'),patch.object(server.urllib.request,'urlopen',return_value=Fake()) as mock:
    # Call integration directly because urlopen patch applies to local calls too.
    d=server.extract('親人');check('模擬上游結果通過後端驗證',d['features']==[row]);req=mock.call_args.args[0];check('金鑰僅放HTTP header','fake-key' not in req.full_url and req.get_header('X-goog-api-key')=='fake-key')
errors=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=b.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept());page.set_content(Path(__file__).with_name("index.html").read_text());page.evaluate("window.fetch=async()=>({ok:true,json:async()=>({configured:false,model:'mock'})})");page.locator('.nav button[data-view=admin]').click();page.click('#newPet');page.fill('#e_name','測試觀察貓');page.select_option('#e_kind','貓');page.fill('#e_remark','親人，安靜');page.locator('#autoAI').locator('xpath=ancestor::details').locator('summary').click()
    page.evaluate("""window.fetch=async (url,opts)=>({ok:true,json:async()=>({features:JSON.parse(opts.body).remark.includes('親人')?[{key:'social',value:true,evidence:'親人'}]:[],model:'mock-gemini'})})""");page.click('#autoAI');page.wait_for_selector('#aiReview:not([hidden])');check('模型草稿不自動寫入',page.locator('#f_social').input_value()=='' and page.evaluate('pets.length')==150);page.click('#applyAI');check('未勾選不補入',page.locator('#f_social').input_value()=='');page.check('[data-ai-key=social]');page.click('#applyAI');check('勾選後補入待儲存欄位',page.locator('#f_social').input_value()=='true' and page.evaluate('pets.length')==150)
    page.fill('#obsContext','日常照護');page.locator('#editForm button[type=submit]').click();check('觀察元資料不完整拒絕儲存',page.evaluate('pets.length')==150);page.fill('#obsDate','2026-11-20');page.select_option('#obsRole','收容所照護人員');page.select_option('#f_quiet','true');page.fill('#ev_quiet','在日常照護觀察期間安靜');page.locator('#editForm button[type=submit]').click();check('人工觀察來源與日期入庫',page.evaluate("pets[0].features.quiet.observation.date==='2026-11-20'"));check('AI來源與模型留存',page.evaluate("pets[0].features.social.model==='mock-gemini'"));
    page.locator('#batchBox summary').click();page.click('#selectBatch');check('批次上限5',page.evaluate('batchSelection.size===5'));page.click('#runBatch');page.wait_for_function('!batchBusy && drafts.size===5');check('批次5筆完成但不更改資料',page.evaluate('drafts.size===5 && pets.length===151'));page.locator('[data-draft-id]').first.click();check('批次審核介面載入',page.locator('#aiReview').is_visible());page.evaluate("window.fetch=async()=>({ok:false,status:429,json:async()=>({error:'額度不足'})})");page.click('#selectBatch');page.click('#runBatch');page.wait_for_function("!batchBusy && document.getElementById('batchNotice').textContent.includes('額度不足')");check('429停止並保留未完成選取',page.evaluate('batchSelection.size===5 && drafts.size===5'));b.close()
http.shutdown()
report={'checks':checks,'page_errors':errors,'live_gemini_tested':False,'mock_api':True};Path(__file__).with_name('v3_test_results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False,indent=2));assert all(c['pass'] for c in checks) and not errors
