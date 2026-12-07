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
      const columns = index === 1 ? 'id,update' : 'id,name,title,update';
      const rows = await fetchRows(index,date,date,columns,active);
      if (!rows || !active()) return;
      const text = rows.map(row => index === 1
        ? `${line(row.update)}\n\n`
        : `${line(row.name)}\n${line(row.title)}\n${line(row.update)}\n\n`).join('');
      const url = URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
      const link = document.createElement('a'); link.href=url; link.download=`${categories[index].title.toLowerCase().replace(/\s+/g,'-')}-${date}.txt`;
      document.body.append(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
      status.textContent=`Downloaded ${rows.length} records for ${date}.`;
    } catch (error) { if(active()) status.textContent=`Download failed: ${error.message}`; }
    finally { button.disabled = !isAdmin(); }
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
