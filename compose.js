'use strict';
const endpoint='https://script.google.com/macros/s/AKfycbxUfBHRAP-IYsZ6IGpN4icI8FFWnpsIp2GL7caIzq7ePoNr3Zk7Xf-cKqWPb8J2qdQjFw/exec';
const $=id=>document.getElementById(id);
const msg=s=>$('message').textContent=s;
let files=[],version=0,reviewVersion=-1,finalDoc,meeting,dirty=false,busy=false,published=false;
const numbering='一二三四五六七八九十';
const blank=['壹、學術討論會','貳、科務會議','一、主席報告及重要宣導事項','（一）主席報告','（二）院務會議重要宣導事項','二、前次會議決議／追蹤列管事項辦理情形','三、報告及討論事項','四、臨時動議','五、下次會議追蹤討論事項'].join('\n');
function stage(id){
    if(id==='review')showPreview(false);
    ['source','review','final'].forEach((s,i)=>{
        $(s).hidden=s!==id;
        document.querySelectorAll('nav span')[i].classList.toggle('on',s===id);
    });
    $('credentials').hidden=id==='review'||published;
    $('actions').hidden=id!=='source';
    $('resume').hidden=reviewVersion!==version;
    msg('');window.scrollTo(0,0);
}
function invalidate(){
    version++;dirty=true;$('consent').checked=false;$('resume').hidden=true;
}
$('info').onsubmit=e=>e.preventDefault();
$('info').oninput=invalidate;
$('text').oninput=invalidate;
$('editor').oninput=()=>dirty=true;
function previewMinutes(target,text){
    const fragment=document.createDocumentFragment();
    minutesLines(text).forEach(({value,decision},i)=>{
        if(i)fragment.append('\n');
        if(!decision){fragment.append(value);return}
        const bold=document.createElement('strong');
        bold.textContent=value;
        fragment.append(bold);
    });
    target.replaceChildren(fragment);
}
function showPreview(on){
    if(on)previewMinutes($('draftPreview'),$('editor').value);
    $('editor').hidden=on;
    $('draftPreview').hidden=!on;
    $('togglePreview').textContent=on?'返回編輯':'預覽草稿';
    $('togglePreview').setAttribute('aria-expanded',String(on));
}
$('togglePreview').onclick=()=>showPreview($('draftPreview').hidden);
$('close').onclick=()=>parent.postMessage('close',location.origin);
window.onbeforeunload=e=>{if((dirty||busy)&&!published){e.preventDefault();e.returnValue=''}};
function task(id,fn){
    $(id).onclick=async()=>{
        if(busy||published)return;
        msg('');
        try{busy=true;await fn()}catch(e){msg(e.message);$('message').scrollIntoView({block:'nearest'})}
        finally{busy=false;$('work').disabled=false}
    };
}
function hold(s){$('work').disabled=true;msg(s);$('message').scrollIntoView({block:'nearest'})}
function base64(file){return new Promise((ok,bad)=>{
    const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=()=>bad(Error('無法讀取 '+file.name));r.readAsDataURL(file);
})}
async function request(data){
    let result;
    try{
        const res=await fetch(endpoint,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
            body:JSON.stringify({...data,access:$('access').value}),signal:AbortSignal.timeout(360000)});
        result=await res.json();
    }catch{throw Error(data.action==='publish'?'未收到公告結果。請先返回清單重新查核，避免重複公告。':'雲端服務未連線或尚未部署，請稍後重試。')}
    if(!result.ok)throw Error(result.error||'未完成，請核對設定。');
    return result;
}
$('transcript').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';
    if(!file||busy)return;
    if(file.size>5000000)return msg('逐字稿檔案請小於 5 MB。');
    if($('text').value&&!confirm('要取代現有逐字稿嗎？'))return;
    try{busy=true;hold('正在匯入逐字稿…');$('text').value=await extract(file);invalidate();msg('已匯入 '+file.name)}
    catch(err){msg(err.message)}finally{busy=false;$('work').disabled=false}
};
function numbered(f,i){
    return '附件'+numbering[i]+'、'+f.name.replace(/^附件\s*(10|[一二三四五六七八九十1-9])[\s、._-]*/,'');
}
function list(){
    $('list').replaceChildren(...files.map((f,i)=>{
        const div=document.createElement('div'),remove=document.createElement('button');
        div.append(numbered(f,i));remove.textContent='移除';
        remove.onclick=()=>{files.splice(i,1);list()};
        div.append(remove);return div;
    }));invalidate();msg('');
}
$('files').onchange=e=>{
    const next=files.concat([...e.target.files]);e.target.value='';
    if(next.length>10||next.reduce((s,f)=>s+f.size,0)>18000000)return msg('附件超過 10 份或 18 MB。');
    if(next.some(f=>!f.size||!/\.(docx|xlsx|pptx|pdf|txt|csv)$/i.test(f.name)))return msg('附件格式不支援或內容為空。');
    files=next;list();
};
function time(s){if(!s)return '待確認';const [h,m]=s.split(':');return (+h<12?'上午':'下午')+' '+String(+h%12||12).padStart(2,'0')+' 時 '+m+' 分'}
function build(m,body){
    const [year,month,day]=m.date.split('-').map(Number);
    const d=(year-1911)+' 年 '+month+' 月 '+day+' 日';
    return ['衛生福利部豐原醫院','藥劑科 '+(year-1911)+' 年第 '+(m.num||'待確認')+' 次'+m.title.replace(/紀錄$/,'')+'紀錄',
        '時　　間：'+d+'　'+time(m.start),'地　　點：'+(m.place||'待確認'),'主　　席：'+(m.chair||'待確認')+'　　　紀錄：'+(m.writer||'待確認'),
        '出席人員：'+(m.people||'待確認'),body,'參、散會：'+d+'　'+time(m.end)].join('\n');
}
async function generate(ai){
    if(!$('info').reportValidity())return;
    const v=Object.fromEntries(new FormData($('info')));
    if($('editor').value&&!confirm('這會取代現有草稿，確定繼續？'))return;
    let body=blank;
    if(ai){
        const text=$('text').value.trim();
        if(!text||!$('access').value||!$('consent').checked)throw Error('請提供逐字稿、管理密碼並確認資料傳送範圍。');
        hold('正在讀取附件並整理草稿，請保持分頁開啟。');
        const refs=[];
        for(const [i,f] of files.entries()){
            refs.push({name:numbered(f,i),...(/\.pdf$/i.test(f.name)?{pdf:await base64(f)}:{text:await extract(f)})});
        }
        if(JSON.stringify(refs).length>25000000||refs.reduce((s,f)=>s+(f.text||'').length,text.length)>300000)throw Error('資料過大，請精簡至 30 萬字以內。');
        body=(await request({action:'draft',consent:true,text,files:refs})).body;
        if(!body?.trim()) throw Error('未收到草稿，請重試。');
        body=checkDraft(body,refs);
    }
    meeting=v;reviewVersion=version;dirty=true;$('editor').value=build(v,body);
    stage('review');
}
task('manual',()=>generate(false));task('generate',()=>generate(true));
$('back').onclick=()=>stage('source');$('resume').onclick=()=>stage('review');
$('edit').onclick=()=>{if(!published)stage('review')};
$('draftSave').onclick=()=>{
    const a=document.createElement('a');a.href=URL.createObjectURL(makeWord($('editor').value));a.download=meeting.date+'_草稿.docx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
};
const excludedAttachments=new WeakSet();
function resetApproval(){$('approve').checked=false;$('publish').disabled=true}
function checkDraft(text,refs){
    const missing=refs.filter((f,i)=>!new RegExp('附件\\s*'+numbering[i]+'(?![一二三四五六七八九十])').test(text));
    if(missing.length)text+='\n\n待確認：下列附件未明確引用，請核對議程並補列或移除此提醒。\n'+missing.map(f=>f.name).join('\n');
    return scanDecisions(text,true);
}
function missingDecision(text){return scanDecisions(text,false)}
function scanDecisions(text,repair){
    const out=[];
    let section='',item='',resolved=false;
    for(const {value:raw,decision} of [...minutesLines(text),{value:null}]){
        if(raw===null){
            if(item&&!resolved){
                if(!repair)return item;
                out.push('　　決議：待確認');
            }
            break;
        }
        const line=raw.trim();
        if(decision&&section){
            out.push(raw);
            const content=line.replace(/^決議\s*[：:]/,'').trim();
            if(item&&/[\p{L}\p{N}]/u.test(content))resolved=true;
            continue;
        }
        const heading=/^(?:[二三四五]、|參、散會|待確認：下列附件)/.test(line);
        const next=section && /^(?:\d+[.．、]|[（(][一二三四五六七八九十\d]+[）)])/.test(line);
        if(heading||next){
            if(item&&!resolved){
                if(!repair)return item;
                out.push('　　決議：待確認');
            }
            item='';resolved=false;
            if(heading){section=/^[二三四五]、/.test(line)?line:'';out.push(raw);continue}
        }
        out.push(raw);
        if(!line||!section||/^[（(]?(?:無|待確認)[）)]?[。.]?$/.test(line))continue;
        if(!item)item=line;
    }
    return repair?out.join('\n'):'';
}
task('finalize',()=>{
    const text=$('editor').value.trim();
    if(!text||/待確認|待核對|待補/.test(text))throw Error('請補齊或修正待確認、待核對及待補欄位。');
    if(!text.includes(verificationDate(meeting.date)))throw Error('內文日期與會議資料不符，請核對。');
    if(text===build(meeting,blank))throw Error('請先填寫會議內容。');
    const missing=missingDecision(text);
    if(missing)throw Error('請在「'+missing.slice(0,40)+'」下方另起一行填寫「決議：」及內容。');
    if(finalDoc)URL.revokeObjectURL($('download').href);
    finalDoc=makeWord(text);
    $('download').href=URL.createObjectURL(finalDoc);
    $('filename').textContent=$('download').download=meeting.date+'_藥劑科'+meeting.title.replace(/[\\/:*?"<>|]/g,'').replace(/紀錄$/,'')+'紀錄.docx';
    previewMinutes($('preview'),text);
    $('selection').replaceChildren(...files.map((f,i)=>{
        const l=document.createElement('label'),check=document.createElement('input');
        check.type='checkbox';
        check.checked=!excludedAttachments.has(f);
        check.onchange=()=>{
            if(check.checked)excludedAttachments.delete(f);
            else excludedAttachments.add(f);
            resetApproval();
        };
        l.append(check,' '+numbered(f,i));return l;
    }));
    if(!files.length)$('selection').textContent='未加入附件';
    resetApproval();stage('final');
});
function verificationDate(date){const [y,m,d]=date.split('-').map(Number);return (y-1911)+' 年 '+m+' 月 '+d+' 日'}
$('approve').onchange=()=>{$('publish').disabled=!$('approve').checked||published};
task('publish',async()=>{
    if(!finalDoc||!$('approve').checked||!$('access').value||reviewVersion!==version)throw Error('請核對定稿、管理密碼及公告範圍。');
    const picked=[...$('selection').querySelectorAll('input')].flatMap((c,i)=>c.checked?[i]:[]);
    if(!confirm('確定在原會議網站公告 '+meeting.date+' 的 Word 定稿及 '+picked.length+' 份附件？'))return;
    hold('正在公告，請勿重複送出。');
    const selected=await Promise.all(picked.map(async i=>({name:numbered(files[i],i),data:await base64(files[i])})));
    const result=await request({action:'publish',approved:true,date:meeting.date,record:{name:$('download').download,data:await base64(finalDoc)},files:selected});
    if(result.date!==meeting.date||result.name!==$('download').download)throw Error('公告回覆不完整，請核對清單。');
    published=true;dirty=false;$('access').value='';$('credentials').hidden=true;
    $('approve').disabled=$('publish').disabled=$('edit').disabled=true;
    $('selection').querySelectorAll('input').forEach(c=>c.disabled=true);
    $('result').textContent='已公告 '+result.name+'。可下載 Word 或返回清單。';msg('');
    parent.postMessage('published',location.origin);
});
stage('source');
