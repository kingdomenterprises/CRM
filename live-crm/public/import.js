(() => {
  const element = (type, text) => Object.assign(document.createElement(type), {textContent:text || ''});
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/, 1)[0];
    const separator = first.includes('\t') ? '\t' : first.includes(',') ? ',' : ';';
    const rows = []; let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') { field += '"'; i++; }
        else quoted = !quoted;
      } else if (!quoted && c === separator) { row.push(field.trim()); field = ''; }
      else if (!quoted && (c === '\r' || c === '\n')) {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field.trim()); if (row.some(Boolean)) rows.push(row);
        row = []; field = '';
      } else field += c;
    }
    if (quoted) throw Error('An unfinished quotation mark was found in the file.');
    row.push(field.trim()); if (row.some(Boolean)) rows.push(row);
    return rows;
  }
  window.importLeadCsv = function(products) {
    const dialog = element('dialog'); dialog.className='csv-dialog';
    const style = element('style', '.csv-dialog{padding:24px;border:1px solid #ddd;border-radius:16px;width:min(470px,94vw);color:#302e2a}.csv-dialog::backdrop{background:#11121088}.csv-dialog h2{margin:0 0 12px}.csv-dialog p{font-size:14px;line-height:1.5}.csv-dialog label{display:grid;gap:5px;margin:12px 0;font-size:14px;font-weight:600}.csv-dialog select,.csv-dialog input{width:100%;padding:8px;border:1px solid #e4e3e1;border-radius:7px;background:white}.csv-dialog footer{display:flex;justify-content:flex-end;gap:10px;margin-top:16px}.csv-dialog button{border-radius:7px;padding:9px 13px;background:#f8f5ed}.csv-dialog button:last-child{color:white;background:#795510}.csv-dialog button:disabled{opacity:.5}');
    const title = element('h2','Import leads'); const help = element('p','Choose a CSV export with customer names and phone numbers. Select the source and product for this batch.');
    dialog.append(style,title,help);
    function label(text, input) { const el = element('label', text); el.append(input); dialog.append(el); return input; }
    function select(text, options) { const el = element('select'); options.forEach(v=>el.add(new Option(v,v))); return label(text,el); }
    const file = label('CSV file',element('input')); file.type='file'; file.accept='.csv,.tsv,text/csv';
    const source = select('Lead source',['Meta','Justdial']); const product = select('Product',products);
    const name = select('Customer name column',[]), phone = select('Phone number column',[]);
    const status = element('p'); status.setAttribute('role','status'); dialog.append(status);
    const buttons = element('footer'), cancel=element('button','Close'), start=element('button','Import'); start.disabled=true;
    buttons.append(cancel,start); dialog.append(buttons); document.body.append(dialog); dialog.showModal();
    let rows=[],busy=false,added=0; dialog.onclose=()=>{dialog.remove();if(added)location.reload()};
    dialog.oncancel=e=>{if(busy)e.preventDefault()}; cancel.onclick=()=>dialog.close();
    file.onchange=async()=>{
      start.disabled=true;
      try {
        const f=file.files[0]; if(!f)return;
        if(f.size>4e6)throw Error('Choose a file smaller than 4 MB.');
        const bytes=await f.arrayBuffer(),sig=new Uint8Array(bytes);
        const text=new TextDecoder(sig[0]===255&&sig[1]===254?'utf-16le':'utf-8').decode(bytes);
        const [header,...data]=parseCSV(text);
        if(!header||header.length<2||!data.length)throw Error('Include a header and at least one customer row.');
        if(data.length>1000)throw Error('Import up to 1,000 leads per file.');
        rows=data;
        for(const [field,pattern] of [[name,/^(full.?name|customer.?name|contact.?person|name)$/i],[phone,/phone|mobile|contact.?number/i]]) {
          field.replaceChildren(new Option('Select a column',''));
          header.forEach((h,i)=>field.add(new Option(h,String(i))));
          const match=header.findIndex(h=>pattern.test(h));if(match>=0)field.value=String(match);
        }
        status.textContent=data.length+' rows ready. Check the two column selections.';start.disabled=false;
      }catch(e){status.textContent=e.message}
    };
    start.onclick=async()=>{
      if(name.value===''||phone.value===''||name.value===phone.value){status.textContent='Choose separate name and phone columns.';return}
      busy=true; [start,cancel,file,source,product,name,phone].forEach(x=>x.disabled=true);
      let skipped=0, invalid=0;
      try {
        const portalHeaders=location.pathname.replace(/\/$/,'')==='/sales'?{'X-CRM-Portal':'sales'}:{};
        const response=await fetch('/api/state',{cache:'no-store',headers:portalHeaders});if(!response.ok)throw Error('Sign in to the live manager workspace first.');
        const state=await response.json();if(!['manager','administrator'].includes(state.role))throw Error('Manager access is required.');
        const signature=(p,s,prod)=>[p.replace(/\D/g,'').slice(-10),s,prod].join('|');
        const seen=new Set(state.leads.map(l=>signature(l.phone,l.source,l.product)));
        for(const [index,row] of rows.entries()){
          const n=row[name.value],p=(row[phone.value]||'').replace(/^p:/i,'').trim(),key=signature(p,source.value,product.value);
          if(!n||p.replace(/\D/g,'').length<7){invalid++;continue}
          if(seen.has(key)){skipped++;continue}
          status.textContent='Importing row '+(index+1)+' of '+rows.length+'…';
          const saved=await fetch('/api/leads',{method:'POST',headers:{...portalHeaders,'Content-Type':'application/json'},body:JSON.stringify({name:n,phone:p,source:source.value,product:product.value,stage:'New'})});
          if(saved.status===400||saved.status===422){invalid++;continue}
          if(!saved.ok)throw Error('Import stopped at row '+(index+2)+'. Close and retry the file to continue.');
          seen.add(key);added++;
        }
        status.textContent=added+' imported · '+skipped+' existing · '+invalid+' invalid.';
      }catch(e){status.textContent=e.message+' Saved so far: '+added+'.'}
      busy=false;cancel.disabled=false;
    };
  };
})();
