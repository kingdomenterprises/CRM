// Adapter for the existing D1-style CRM API, using parameterized Postgres queries.
const mixedCase = new Set("financeDocuments accessRole loginName pwdSalt pwdHash sessionHash sessionUntil lockedUntil invitationHash invitationExpires employeeId followUp updatedAt createdAt subtotalPaise taxPaise totalPaise requestId requestHash".split(" "));
export function translate(sql) {
  let n=0;
  const text=sql.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|name\s+COLLATE\s+NOCASE|\?|[A-Za-z_][A-Za-z_0-9]*/g, token=>{
    if(token[0]==="'"||token[0]==='"')return token;
    if(token==="?")return "$"+(++n);
    if(/^name\s+COLLATE/i.test(token))return "lower(name)";
    return mixedCase.has(token)?'"'+token+'"':token;
  });
  return {text,count:n};
}
export function adapter(query){
  function normalize(row){
    if(!row)return null;
    for(const key of ["invitationExpires","sessionUntil","lockedUntil","subtotalPaise","taxPaise","totalPaise"]){
      if(row[key]!=null){const n=Number(row[key]);if(!Number.isSafeInteger(n))throw Error("Integer outside supported range");row[key]=n;}
    }
    return row;
  }
  return {
    prepare(sql){
      const {text,count}=translate(sql);
      return {bind(...args){
        if(args.length!==count)throw Error("SQL parameter mismatch");
        const execute=async()=> (await query(text,args)).map(normalize);
        return {first:async()=> (await execute())[0]??null,all:async()=>({results:await execute()})};
      }};
    },
    batch: statements=>Promise.all(statements.map(s=>s.all()))
  };
}
