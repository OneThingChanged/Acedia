import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function exercise() {
  const wait = () => new Promise(resolve => setTimeout(resolve, 100));
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const visible = element => element.getClientRects().length > 0;
  const button = label => { const buttons = [...document.querySelectorAll("button")].filter(visible); return buttons.find(el => el.textContent.trim() === label) || buttons.find(el => el.getAttribute('aria-label') === label); };
  const click = async label => { const el = button(label); check(el, "Missing button: " + label); el.click(); await wait(); };
  const panel = () => document.querySelector('.properties-panel:not([hidden])');
  const field = label => document.querySelector('[aria-label="' + label + '"]');
  const edit = async (input, value) => {
    input.focus(); Object.getOwnPropertyDescriptor(input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true })); await wait();
  };
  const geometry = () => {
    const dialog = document.querySelector('.properties-dialog').getBoundingClientRect();
    const footer = document.querySelector('.properties-footer').getBoundingClientRect();
    check(dialog.width >= Math.min(1120, innerWidth - 48) - 2, "Dialog still narrow: " + dialog.width);
    check(dialog.x >= 0 && dialog.right <= innerWidth + 1 && dialog.bottom <= innerHeight + 1, "Dialog outside viewport");
    check(footer.bottom <= dialog.bottom && footer.top > dialog.top, "Footer outside dialog");
    check(panel().scrollWidth <= panel().clientWidth + 1, "Panel horizontal overflow");
    check(document.documentElement.scrollWidth <= innerWidth, "Page horizontal overflow");
  };
  await wait(); await wait(); geometry();
  check(document.querySelector('.property-path code').textContent.length > 100, "Long path missing");
  await click("실행 옵션"); geometry();
  const toggle = panel().querySelector('input[type="checkbox"]'); toggle.click(); await wait();
  check(!window.fixtureAgent.dangerous, "Options auto-saved before Save");
  await click("기본 정보"); await click("실행 옵션");
  check(panel().querySelector('input[type="checkbox"]').checked, "Tab change lost draft");
  window.confirm = () => false;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await wait();
  check(document.querySelector('.properties-dialog'), "Escape discarded dirty draft");
  await click("변경 저장"); check(window.fixtureAgent.dangerous, "Explicit save did not apply");
  await click("+ 인수 추가"); await edit(field("추가 인수 1"), "--profile");
  await click("변경 저장"); check(window.fixtureAgent.launchOptions.args[0] === "--profile", "Saved stale field value");
  await click("+ 변수 추가"); await edit(field("환경변수 1 이름"), "CODEX_HOME");
  check(button("변경 저장").disabled, "Invalid environment allowed save");
  field("환경변수 1 삭제").click(); await wait();
  await edit(field("추가 인수 1"), "--verbose");
  window.fixturePatch({ launchOptions: { executable: "", args: ["--external"], env: [] } }); await wait();
  await click("변경 저장"); check(window.fixtureAgent.launchOptions.args[0] === "--external" && document.body.textContent.includes("다른 창에서 실행 옵션"), "Concurrent options were overwritten");
  window.confirm = () => true; await click("현재 값 다시 불러오기");
  window.fixturePatch({ status: "running", runtimeStatus: "running" }); await wait();
  check(panel().querySelector('select').disabled, "Running account change enabled");
  window.fixturePatch({ status: "idle", runtimeStatus: "idle" }); await wait();
  const account = panel().querySelector('select'); account.value = '22222222-2222-4222-8222-222222222222'; account.dispatchEvent(new Event('change', {bubbles:true})); await wait();
  const handoffLabel = [...panel().querySelectorAll('label')].find(element => element.textContent.includes('현재 작업을 새 계정에 인계'));
  check(handoffLabel?.querySelector('input')?.checked, 'Fresh account handoff was not offered by default');
  window.fixtureAccountFailure = true; await click("변경 저장");
  check(!window.fixtureAgent.codexAccountId && document.body.textContent.includes("계정 변경 실패"), "Account failure discarded draft or claimed success");
  window.fixtureAccountFailure = false; await click("변경 저장"); check(window.fixtureAgent.codexAccountId && window.fixtureIncludeHandoff === true, "Account or handoff choice was not saved");
  await click("넓게"); geometry(); await click("기본 크기");
  window.fixtureShow("project"); await wait(); await wait(); geometry();
  check(document.querySelector('.property-metrics').textContent.includes('6.00 KiB'), "Project size summary missing");
  await click("기록 관리");
  await click("지난 대화 · 1");
  const search = field("기록 검색"); await edit(search, "does-not-match"); check(!panel().querySelector('.session-storage-card'), "Search did not filter history");
  await edit(search, "33333333"); check(panel().querySelectorAll('.session-storage-card').length === 1, "Past history not isolated");
  panel().querySelector('details').open = true; await wait(); geometry();
  window.confirm = () => false; await click("삭제"); check(!window.fixtureCalls.some(call => call.command === 'session_storage_delete'), "Cancelled deletion reached backend");
  window.confirm = () => true; await click("삭제"); check(window.fixtureCalls.filter(call => call.command === 'session_storage_delete').length === 1, "Confirmed history deletion missing");
  window.fixturePatch({status:'running',runtimeStatus:'running'}); await wait(); await click("현재 세션 · 1"); await edit(search, ""); panel().querySelector('details').open = true; await wait(); check(button("삭제").disabled, "Active transcript deletion enabled");
  await click("명령 및 시작"); panel().querySelector('details').open = true; await wait();
  const name = panel().querySelector('input'); await edit(name, "Draft command");
  await click("개요"); await click("명령 및 시작"); check(panel().querySelector('input').value === "Draft command", "Command draft lost across tabs");
  window.confirm = () => false; document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await wait(); check(document.querySelector('.properties-dialog'), "Project close discarded command draft");
  await edit(panel().querySelector('textarea'), "echo fixture"); await click("명령 저장");
  check(window.fixtureCalls.some(call => call.command === 'saved_commands_set'), "Command save missing");
  await click("현재 세션"); await click("정보 보기"); check(document.querySelector('.properties-header').textContent.includes("세션 속성"), "Project session navigation failed");
  window.fixtureShow("usage"); await wait(); await wait(); await click("에이전트 사용량"); geometry();
  check(panel().querySelectorAll('.property-card').length === 1, "Unused profile leaked into current quotas");
  await click("이전·기타 프로필"); check(panel().textContent.includes('보관 프로필'), "Old profile unavailable for review");
  await click("기본 화면에 표시"); await click("현재 계정"); check(panel().querySelectorAll('.property-card').length === 2, "Restore did not show unused profile");
  const card = [...panel().querySelectorAll('.property-card')].find(el=>el.textContent.includes('보관 프로필')); card.querySelector('button').click(); await wait();
  check(panel().querySelectorAll('.property-card').length === 1, "Hide did not remove default quota");
  window.fixtureShow('closed'); await wait();
  const opener = document.querySelector('#fixture-opener'); opener.focus(); opener.click(); await wait();
  check(document.activeElement === document.querySelector('.properties-dialog'), 'Dialog did not receive focus');
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));
  check(document.activeElement === button('넓게'), 'Tab did not enter dialog controls');
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true}));
  check(document.activeElement === button('닫기'), 'Reverse Tab escaped the dialog');
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await wait();
  check(document.activeElement === opener && !document.querySelector('.properties-dialog'), 'Close did not restore focus');
  localStorage.setItem('multiagent.statusBar.v1', JSON.stringify({selectedAccount:'codex'}));
  window.fixtureShow('usage'); await wait();
  const profiles = ['codex','claude'].flatMap(provider => ['default','personal','work'].map((id,index)=>({key:`${provider}:${id}`,provider,id,label:index===0?provider:index===1?'개인 계정':'업무 계정',registered:true,current:false,hidden:false,visible:true})));
  const base = {primary:{usedPercent:25,windowMinutes:300,resetsAt:null},secondary:null,credits:{},updatedAt:Date.now()};
  window.fixtureSetQuotaData({profiles,limits:profiles.filter(profile=>profile.id!=='work').map(profile=>({...base,limitId:profile.id==='default'?profile.provider:profile.key,limitName:(profile.provider==='codex'?'Codex':'Claude')+(profile.id==='default'?'':` · ${profile.label}`),profile}))});
  await wait(); await wait(); await wait();
  const segments = [...document.querySelectorAll('.usage-status-provider')];
  check(segments.length===1, 'Legacy selection was not preserved');
  check(!document.querySelector('.usage-account-scroll'), 'Multi-account strip was not removed');
  check(document.querySelector('.usage-status-bar').getBoundingClientRect().height===28,'Accounts changed footer height');
  await click('에이전트 사용량'); geometry(); check(panel().querySelectorAll('.property-card').length===6,'Account overview omitted registered accounts');
  check([...panel().querySelectorAll('.property-card')].filter(el=>el.textContent.includes('한도 확인 전')).length===2,'Overview did not explain pending quotas');
  const choice = key => panel().querySelector('input[type="checkbox"][value="'+key+'"]');
  const currentKeys = () => [...document.querySelectorAll('.usage-status-provider[data-profile-key]')].map(el=>el.dataset.profileKey);
  const currentKey = () => currentKeys()[0];
  choice('claude:work').click(); await wait();
  check(currentKeys().includes('codex') && currentKeys().includes('claude:work') && document.querySelector('.usage-status-provider[data-profile-key="claude:work"]').textContent.includes('한도 확인 전'),'Second selection replaced first or pending quota fabricated');
  check(panel().querySelectorAll('input[type="checkbox"]:checked').length===2,'Multiple accounts were not checked');
  const originalSet = Storage.prototype.setItem;
  try {
    Storage.prototype.setItem = function(key,value) { if(key==='multiagent.statusBar.v1')throw Error('fixture save failure'); return originalSet.call(this,key,value); };
    choice('codex:personal').click(); await wait();
    check(currentKeys().length===2 && !currentKeys().includes('codex:personal') && document.querySelector('[role="status"]').textContent.includes('저장하지 못했습니다'),'Failed status selection was published');
  } finally { Storage.prototype.setItem = originalSet; }
  choice('codex:personal').click(); await wait(); check(currentKeys().length===3 && currentKeys().includes('codex:personal'),'Third selection did not update status bar');
  window.fixtureShow('closed'); await wait(); window.fixtureShow('usage'); await wait(); await wait(); await wait();
  check(currentKeys().length===3 && currentKeys().includes('codex:personal'),'Selections lost when reopening workspace');
  const changeFromPeer = patch => { const value=JSON.stringify({...JSON.parse(localStorage.getItem('multiagent.statusBar.v1')), ...patch}); localStorage.setItem('multiagent.statusBar.v1',value); window.dispatchEvent(new StorageEvent('storage',{key:'multiagent.statusBar.v1',newValue:value,storageArea:localStorage})); };
  changeFromPeer({selectedAccounts:['claude:work']}); await wait(); check(currentKey()==='claude:work','Selection did not sync from another window');
  const renamed = profiles.map(profile=>profile.key==='claude:work'?{...profile,label:'이름 변경 확인'}:profile);
  window.fixtureSetQuotaData({profiles:renamed,limits:profiles.filter(profile=>profile.id!=='work').map(profile=>({...base,limitId:profile.id==='default'?profile.provider:profile.key,profile}))});
  await wait(); await wait(); await wait(); check(currentKey()==='claude:work' && document.querySelector('.usage-status-provider').textContent.includes('이름 변경 확인'),'Rename lost selected identity');
  window.fixtureSetQuotaData({profiles:renamed.map(profile=>profile.key==='claude:work'?{...profile,registered:false,visible:false}:profile),limits:profiles.filter(profile=>profile.id!=='work').map(profile=>({...base,limitId:profile.id==='default'?profile.provider:profile.key,profile}))});
  await wait(); await wait(); await wait(); check(currentKeys().length===0,'Removed selected account remained visible');
  window.fixtureSetQuotaData({profiles,limits:profiles.filter(profile=>profile.id!=='work').map(profile=>({...base,limitId:profile.id==='default'?profile.provider:profile.key,profile}))});
  await wait(); await wait(); await wait();
  changeFromPeer({codex:false,claude:false}); await wait(); check(!currentKey(),'Disabled providers still selected');
  await click('에이전트 사용량'); check(panel().querySelectorAll('.property-card').length===6,'No selection made account overview inaccessible');
  check([...panel().querySelectorAll('input[type="checkbox"]')].every(input=>input.disabled),'Disabled providers could be selected');
  changeFromPeer({codex:true,claude:true}); await wait();
  choice('claude:work').click(); await wait(); check(currentKeys().length===0,'Last checkbox did not clear selection');
  window.fixtureShow('closed'); await wait(); window.fixtureShow('usage'); await wait(); await wait();
  check(currentKeys().length===0,'Explicit empty selection reset on reopen');
  await click('에이전트 사용량'); choice('codex').click(); choice('claude').click(); await wait();
  check(currentKeys().length===2,'Could not reselect multiple accounts after clearing');
  const pendingCard = [...panel().querySelectorAll('.property-card')].find(el=>el.textContent.includes('업무 계정')); pendingCard.querySelector('button').click(); await wait();
  check(panel().querySelectorAll('.property-card').length===5,'Pending quota account could not be hidden');
  await click('이전·기타 프로필'); await click('기본 화면에 표시'); await click('현재 계정');
  check(panel().querySelectorAll('.property-card').length===6,'Pending quota account could not be restored');
  // A slow live refresh must survive focus/poll reads and cannot be queued twice.
  let finishRefresh;
  window.fixtureRefreshHandler = () => new Promise(resolve => { finishRefresh = resolve; });
  const beforeRefresh = window.fixtureCalls.filter(call => call.command === 'usage_rate_limits_get' && call.args.refresh).length;
  await click('모든 계정 새로고침');
  check(button('갱신 중…').disabled && document.querySelector('.usage-status-refresh').disabled, 'Refresh buttons allow overlapping requests');
  check(panel().textContent.includes('최신 한도 조회 중'), 'Per-account refreshing state missing');
  document.querySelector('.usage-status-refresh').click();
  window.dispatchEvent(new Event('focus')); await wait(); await wait();
  check(window.fixtureCalls.filter(call => call.command === 'usage_rate_limits_get' && call.args.refresh).length === beforeRefresh + 1, 'Duplicate live refresh');
  const refreshedProfiles = profiles.map(profile => ({...profile, refresh:{status:profile.key==='codex:personal'?'timeout':profile.key==='claude:work'?'login_required':'success',checkedAt:Date.now()}}));
  const refreshedLimits = refreshedProfiles.filter(profile=>profile.key!=='claude:work').map(profile=>({...base,primary:{...base.primary,usedPercent:profile.key==='codex:personal'?25:68},limitId:profile.id==='default'?profile.provider:profile.key,profile}));
  finishRefresh({updatedAt:Date.now(),profiles:refreshedProfiles,limits:refreshedLimits}); await wait(); await wait();
  check(!button('모든 계정 새로고침').disabled && !document.querySelector('.usage-status-refresh').disabled,'Refresh did not settle');
  const refreshedCard = key => panel().querySelector('[data-profile-key="'+key+'"]');
  check(refreshedCard('codex:work').textContent.includes('68%') && refreshedCard('codex:work').textContent.includes('최신 한도 조회 완료'),'Idle account quota not refreshed');
  check(refreshedCard('codex:personal').textContent.includes('25%') && refreshedCard('codex:personal').textContent.includes('마지막으로 확인한'),'Failed refresh lost cached usage');
  check(refreshedCard('claude:work').textContent.includes('로그인이 필요') && !refreshedCard('claude:work').textContent.includes('%'),'Missing login has fabricated usage');
  geometry();
  window.fixtureRefreshHandler = async () => { throw Error('fixture transport failed'); };
  await click('모든 계정 새로고침');
  check(document.querySelector('.properties-footer').textContent.includes('사용량을 갱신하지 못했습니다'),'Transport failure is not visible in dialog');
  check(refreshedCard('codex:work').textContent.includes('68%'),'Transport failure erased quotas');
  window.fixtureRefreshHandler = undefined;
  await click('닫기'); await click('새로고침');
  check(window.fixtureCalls.at(-1).command==='usage_rate_limits_get' && window.fixtureCalls.at(-1).args.refresh,'Footer refresh did not request live quotas');
  console.log('ACCOUNT_QUOTA_REFRESH_OK '+innerWidth+'x'+innerHeight);
  console.log('SINGLE_ACCOUNT_STATUS_BAR_OK '+innerWidth+'x'+innerHeight);
  check(!window.fixtureCalls.some(call=>['spawn_pty','kill_pty'].includes(call.command)), "Property editing changed terminal processes");
  return 'PROPERTIES_UI_OK '+innerWidth+'x'+innerHeight;
}

if (process.versions.electron) {
  const { app, BrowserWindow } = require("electron");
  const directory = process.env.ACEDIA_PROPERTIES_DIRECTORY;
  app.setPath("userData", path.join(directory, "profile"));
  app.whenReady().then(async () => { try {
    const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
    const errors = []; win.webContents.on('console-message',event=>{if(event.level==='error')errors.push(event.message);});
    for (const [width,height] of [[1202,801],[800,640],[390,844]]) {
      win.setContentSize(width,height); await win.loadFile(path.join(directory,"index.html"));
      console.log(await win.webContents.executeJavaScript('('+exercise.toString()+')().catch(error=>{throw Error(error.stack+"\\n"+document.querySelector(".properties-panel:not([hidden])")?.innerText)})'));
      if(process.env.ACEDIA_PROPERTIES_SCREENSHOTS) {
        await fs.mkdir(process.env.ACEDIA_PROPERTIES_SCREENSHOTS,{recursive:true});
        for (const screen of ['session','project','usage']) {
          await win.webContents.executeJavaScript(`window.fixtureShow('${screen}')`); await new Promise(resolve=>setTimeout(resolve,250));
          if(screen==='usage') {
            await fs.writeFile(path.join(process.env.ACEDIA_PROPERTIES_SCREENSHOTS,`status-bar-${width}.png`),(await win.webContents.capturePage()).toPNG());
            await win.webContents.executeJavaScript("document.querySelector('.usage-account-overview').click()"); await new Promise(resolve=>setTimeout(resolve,150));
          }
          await fs.writeFile(path.join(process.env.ACEDIA_PROPERTIES_SCREENSHOTS,`${screen}-${width}.png`),(await win.webContents.capturePage()).toPNG());
        }
      }
    }
    if(errors.length)throw Error(errors.join('\n')); app.exit(0);
  } catch(error) { console.error(error); app.exit(1); } });
} else {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(),"acedia-properties-"));
  try {
    const { build } = await import("esbuild");
    await build({ entryPoints:[path.join(root,"scripts/fixtures/properties-renderer.tsx")],bundle:true,jsx:'automatic',define:{'import.meta.env':'{}','__MULTIAGENT_APP_VERSION__':JSON.stringify('properties-smoke')},outfile:path.join(directory,'renderer.js') });
    await fs.writeFile(path.join(directory,'index.html'),'<meta charset="utf-8"><link rel="stylesheet" href="renderer.css"><div id="root"></div><script src="renderer.js"></script>');
    const env = {...process.env,ACEDIA_PROPERTIES_DIRECTORY:directory}; delete env.ELECTRON_RUN_AS_NODE;
    await new Promise((resolve,reject)=> {
      const child=spawn(require('electron'),[fileURLToPath(import.meta.url)],{cwd:root,env,stdio:'inherit',windowsHide:true});
      const timer=setTimeout(()=>{child.kill();reject(Error('Properties smoke timed out'));},60000);
      child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(Error('Properties smoke failed: '+code));});
    });
  } finally {
    if(path.dirname(directory)!==path.resolve(os.tmpdir())||!path.basename(directory).startsWith('acedia-properties-'))throw Error('Unsafe temporary directory');
    await fs.rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
}
