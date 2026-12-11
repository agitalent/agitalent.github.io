window.createFeedsDashboard = function (client, auth, categories, categoryFilter) {
  const root = document.getElementById('feed-dashboard');
  const start = root.querySelector('[name="start"]'), end = root.querySelector('[name="end"]');
  const status = root.querySelector('[role="status"]'), charts = root.querySelector('.feed-daily-grid');
  let revision = 0, series = [], busy = false;
  const today = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const day = new Date(today + 'T00:00:00Z'); day.setUTCDate(day.getUTCDate()-6);
  start.value = day.toISOString().slice(0,10); end.value = today;
  const isAdmin = () => auth.user?.rights === 'admin';
  const line = value => String(value ?? '').replace(/[\r\n]+/g, ' ');
  async function fetchRows(index, from, to, columns, active) {
    const rows = [];
    for (let offset=0; ; ) {
      const {data,error} = await client.from('feeds').select(columns).or(categoryFilter(index)).gte('date',from).lte('date',to).order('date',{ascending:true}).order('id',{ascending:true}).range(offset,offset+499);
      if (!active()) return null;
      if (error) throw error;
      if (!data?.length) return rows;
      rows.push(...data); offset += data.length;
    }
  }
  async function download(index, date, button) {
    if (!isAdmin() || button.disabled) return;
    const user = auth.user, version = revision;
    button.disabled = true; status.textContent = 'Preparing download…';
    const active = () => isAdmin() && auth.user === user && revision === version;
    try {
      const columns = 'id,name,title,update';
      const rows = await fetchRows(index,date,date,columns,active);
      if (!rows || !active()) return;
      const text = rows.map(row => index === 1
        ? `${line(row.update)}\n\n`
        : `${line(row.name)}\n${line(row.title)}\n${line(row.update)}\n\n`).join('');
      const sheetRows = index === 1
        ? rows.map(row => [line(row.name), line(row.title).trim() || 'founder'])
        : rows.map(row => [line(row.name), line(row.title)]);
      const workbook = await createXlsx(['name','title'], sheetRows);
      if (!active()) return;
      const xlsxUrl = URL.createObjectURL(new Blob([workbook],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      const xlsxLink = document.createElement('a'); xlsxLink.href=xlsxUrl;
      xlsxLink.download=`${categories[index].title.toLowerCase().replace(/\s+/g,'-')}-${date}.xlsx`;
      document.body.append(xlsxLink); xlsxLink.click(); xlsxLink.remove(); setTimeout(()=>URL.revokeObjectURL(xlsxUrl),10000);
      const url = URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
      const link = document.createElement('a'); link.href=url; link.download=`${categories[index].title.toLowerCase().replace(/\s+/g,'-')}-${date}.txt`;
      setTimeout(()=>{ document.body.append(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000); },250);
      status.textContent=`Downloaded ${rows.length} records for ${date}.`;
    } catch (error) { if(active()) status.textContent=`Download failed: ${error.message}`; }
    finally { button.disabled = !isAdmin(); }
  }
  function createXlsx(headers, rows) {
    const esc=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
    const all=[headers,...rows];
    const sheet=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${all.map((row,ri)=>`<row r="${ri+1}">${row.map((value,ci)=>{let col='',n=ci+1;while(n){let r=(n-1)%26;col=String.fromCharCode(65+r)+col;n=Math.floor((n-1)/26)}return `<c r="${col}${ri+1}" t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`}).join('')}</row>`).join('')}</sheetData></worksheet>`;
    const files={
      '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      '_rels/.rels':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/workbook.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Feeds" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml':sheet
    };
    const encoder=new TextEncoder(),crcTable=Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
    const crc32=data=>{let c=0xffffffff;for(const b of data)c=crcTable[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0};
    const chunks=[],central=[];let offset=0;
    const u16=n=>[n&255,(n>>>8)&255],u32=n=>[n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255];
    for(const [name,content] of Object.entries(files)){
      const n=encoder.encode(name),d=encoder.encode(content),crc=crc32(d);
      const local=new Uint8Array([...u32(0x04034b50),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(crc),...u32(d.length),...u32(d.length),...u16(n.length),...u16(0),...n,...d]);chunks.push(local);
      central.push(new Uint8Array([...u32(0x02014b50),...u16(20),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(crc),...u32(d.length),...u32(d.length),...u16(n.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset),...n]));offset+=local.length;
    }
    const centralSize=central.reduce((sum,item)=>sum+item.length,0);
    return new Blob([...chunks,...central,new Uint8Array([...u32(0x06054b50),...u16(0),...u16(0),...u16(central.length),...u16(central.length),...u32(centralSize),...u32(offset),...u16(0)])]).arrayBuffer();
  }
  function render() {
    charts.replaceChildren();
    series.forEach((counts,index) => {
      const card=document.createElement('article'); card.className='feed-daily-card';
      const heading=document.createElement('h3'); heading.textContent=index===0?'Direct new hires':categories[index].title;
      const chart=document.createElement('div'); chart.className='feed-daily-bars';
      const maximum=Math.max(1,...counts.map(item=>item.count));
      counts.forEach(({date,count}) => {
        const button=document.createElement('button'); button.type='button'; button.className='feed-daily-bar'; button.disabled=!isAdmin();
        button.setAttribute('aria-label',`${heading.textContent}, ${date}: ${count} new entries${isAdmin()?'; download details':''}`);
        button.title=`${date}: ${count}`;
        const value=document.createElement('span'); value.className='feed-daily-value'; value.textContent=count;
        const track=document.createElement('span'); track.className='feed-daily-track';
        const fill=document.createElement('span'); fill.className='feed-daily-fill'; fill.style.height=`${count/maximum*85}%`; fill.append(value); track.append(fill);
        const label=document.createElement('span'); label.className='feed-daily-date'; label.textContent=date.slice(5);button.append(track,label);
        button.addEventListener('click',()=>download(index,date,button)); chart.append(button);
      });
      card.append(heading,chart);charts.append(card);
    });
  }
  function hide() {
    ++revision; busy=false; series=[]; root.hidden=true;
    charts.replaceChildren(); status.textContent='';
  }
  async function load() {
    if (!isAdmin()) { hide(); return; }
    root.hidden=false;
    if (!start.value || !end.value || start.value>end.value) { status.textContent='Choose a valid start and end date.'; return; }
    const version=++revision; busy=true; series=[];charts.replaceChildren();status.textContent='Loading daily counts…';
    const from=start.value,to=end.value;
    try {
      if (!client) throw new Error('Feed service is unavailable.');
      const days=[];for(let date=new Date(from+'T00:00:00Z');date<=new Date(to+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+1)) days.push(date.toISOString().slice(0,10));
      const results=await Promise.allSettled(categories.slice(0,3).map((_,index)=>fetchRows(index,from,to,'id,date',()=>version===revision && isAdmin())));
      if(version!==revision || !isAdmin())return;
      const failure=results.find(result=>result.status==='rejected');if(failure)throw failure.reason;
      series=results.map(result=>{const counts=new Map();for(const row of result.value)counts.set(row.date,(counts.get(row.date)||0)+1);return days.map(date=>({date,count:counts.get(date)||0}));});
      render();status.textContent='';
    } catch(error){if(version===revision)status.textContent=`Could not load dashboard: ${error.message}`;}
    finally{if(version===revision)busy=false;}
  }
  const filterToggle=root.querySelector('.feed-filter-toggle'), filters=root.querySelector('form');
  filterToggle.addEventListener('click',()=>{filters.hidden=!filters.hidden;filterToggle.setAttribute('aria-expanded',String(!filters.hidden));filterToggle.textContent=filters.hidden?'Show filters':'Hide filters';});
  root.querySelector('form').addEventListener('submit',event=>{event.preventDefault();load();});
  return {load,refresh(){
    if (!isAdmin()) { hide(); return; }
    const wasHidden=root.hidden; root.hidden=false;
    if (wasHidden) { load(); return; }
    if (!busy) { render(); status.textContent=''; }
  }};
};
