'use strict';
const {zipSync,unzipSync,strToU8,strFromU8}=fflate;
const wordType='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
async function extract(file){
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(/\.(txt|csv)$/i.test(file.name)){
        try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
        catch{return new TextDecoder('big5').decode(bytes)}
    }
    let size=0;
    const docs=unzipSync(bytes,{filter:f=>{
        if(!/^(word\/document|ppt\/slides\/slide\d+|xl\/(sharedStrings|worksheets\/sheet\d+))\.xml$/.test(f.name)) return false;
        size+=f.originalSize;
        if(size>50000000) throw Error('解壓後檔案過大。');
        return true;
    }});
    const nodes=(el,tag)=>Array.from(el.getElementsByTagNameNS('*',tag));
    const read=k=>{
        const doc=new DOMParser().parseFromString(strFromU8(docs[k]),'application/xml');
        if(nodes(doc,'parsererror').length) throw Error('無法解析 '+file.name);
        return doc;
    };
    const shared='xl/sharedStrings.xml';
    const strings=docs[shared]?nodes(read(shared),'si').map(x=>x.textContent):[];
    const text=Object.keys(docs).filter(k=>k!==shared).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).map(k=>{
        const doc=read(k);
        if(k.startsWith('xl/'))return nodes(doc,'row').map(row=>nodes(row,'c').map(c=>{
            const v=nodes(c,'v')[0]?.textContent||'';
            return c.getAttribute('t')==='s'?strings[v]:nodes(c,'is')[0]?.textContent||v;
        }).join('\t')).join('\n');
        const line=p=>nodes(p,'t').map(n=>n.textContent).join('');
        if(k.startsWith('ppt/')){
            // Keep slide tables aligned, including empty schedule cells.
            const isCell=p=>p.parentNode?.parentNode?.localName==='tc';
            const text=nodes(doc,'p').filter(p=>!isCell(p)).map(line);
            for(const table of nodes(doc,'tbl')){
                text.push('表格（每列以｜分欄，空欄表示未填）');
                for(const row of nodes(table,'tr')){
                    text.push(nodes(row,'tc').map(c=>nodes(c,'p').map(line).join(' ').trim()||'〔空〕').join('｜'));
                }
            }
            return text.join('\n');
        }
        return nodes(doc,'p').map(line).join('\n');
    }).join('\n').trim();
    if(!text)throw Error(file.name+' 沒有可讀文字，請轉成 PDF 或文字檔。');
    return text;
}
function minutesLines(text){
    let inDecision=false;
    let indent=0;
    return text.split(/\r?\n/).map(value=>{
        const line=value.trim();
        const start=/^決議\s*[：:]/.test(line);
        const depth=value.length-value.trimStart().length;
        const continuation=inDecision && depth>0 &&
            !(depth<=indent && /^(?:\d+[.．、]|[（(][一二三四五六七八九十\d]+[）)])/.test(line)) &&
            !/^(?:[一二三四五壹貳參]、|討論要點|說明|報告人|案由|宣導｜)/.test(line);
        if(start)indent=depth;
        inDecision=start||Boolean(continuation&&line);
        return {value,decision:inDecision};
    });
}
function makeWord(text){
    const esc=v=>v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    function para(value,title=false,bold=false){
        return '<w:p><w:pPr>'+(title||bold?'<w:keepNext/>':'')+'<w:spacing w:after="60" w:line="330" w:lineRule="auto"/>'+(title?'<w:jc w:val="center"/>':'')+'</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="標楷體"/>'+(title||bold?'<w:b/>':'')+'<w:sz w:val="'+(title?34:28)+'"/></w:rPr><w:t xml:space="preserve">'+esc(value)+'</w:t></w:r></w:p>';
    }
    function table(rows){
        const borders=['top','left','right','bottom','insideH','insideV'].map(x=>'<w:'+x+' w:val="single" w:sz="5"/>').join('');
        return '<w:tbl><w:tblPr><w:tblBorders>'+borders+'</w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="1800"/><w:gridCol w:w="5800"/><w:gridCol w:w="1800"/></w:tblGrid>'+[['報告人','宣導內容','需宣導科室'],...rows].map((row,i)=>'<w:tr>'+row.map((v,j)=>'<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="'+(j===1?5800:1800)+'"/></w:tcPr>'+para(v,false,!i)+'</w:tc>').join('')+'</w:tr>').join('')+'</w:tbl>';
    }
    let body='',rows=[];
    const flush=()=>{if(rows.length){body+=table(rows);rows=[]}};
    minutesLines(text).forEach(({value:s,decision},i)=>{
        const cells=s.split('｜');
        if(cells[0]==='宣導'&&cells.length===4){rows.push(cells.slice(1));return}
        flush();
        if(s.trim())body+=para(s,i<2,decision||/^(?:[壹貳一二三四五]、|（[一二]）|\d+\.\s)/.test(s));
    });flush();
    const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    return new Blob([zipSync({
        '[Content_Types].xml':strToU8(xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
        '_rels/.rels':strToU8(xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
        'word/document.xml':strToU8(xml+'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1020" w:bottom="1020" w:left="1248" w:right="1248" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>')
    })],{type:wordType});
}
