import { google } from 'googleapis';

const TOI_DA = { B: 150, C: 90, D: 500 }; // tổng số mỗi bảng
const TOI_DA_MON = 30; // mỗi môn của Bảng C
const MON = ['Word', 'Excel', 'PowerPoint'];

export const config = { maxDuration: 60 };

// Khóa xếp hàng bằng Redis: mỗi lúc chỉ một lượt được đọc, đếm và ghi sheet
async function redis(...cmd){
  const url=process.env.UPSTASH_REDIS_REST_URL||process.env.KV_REST_API_URL;
  const token=process.env.UPSTASH_REDIS_REST_TOKEN||process.env.KV_REST_API_TOKEN;
  if(!url||!token)throw new Error('Missing Redis credentials');
  const r=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:JSON.stringify(cmd)});
  const data=await r.json();
  if(!r.ok||data.error)throw new Error(`Redis: ${data.error||r.status}`);
  return data.result;
}
async function xepHang(viec){
  const key='lock:dang-ky', ma=crypto.randomUUID(), han=Date.now()+25000;
  while(await redis('SET',key,ma,'NX','PX','30000')!=='OK'){
    if(Date.now()>han)return {busy:true};
    await new Promise(ok=>setTimeout(ok,300+Math.random()*400));
  }
  try{return await viec();}
  finally{ // chỉ xóa khóa của chính lượt này
    await redis('EVAL',"if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0",'1',key,ma).catch(e=>console.error(e.message));
  }
}

const CLASSES = new Set('6N 6T 6V01 6V02 6V1 6V2 6V3 6V4 6V5 6V6 6V7 7N 7T 7V01 7V02 7V1 7V2 7V3 7V4 7V5 7V6 8N 8T 8V01 8V02 8V1 8V2 8V3 8V4 8V5 9N 9T 9V01 9V02 9V1 9V2 9V3 9V4 9V5 10D01 10D4 10D5 10I0 10I1 10I2 10I3 10I4 10V1 10V2 11D3 11D4 11I0 11I1 11I2 11I3 11V1 11V2 12D01 12D4 12D5 12D6 12I0 12I1 12I2 12I3 12V1 12V2'.split(' '));
const clean = (x,n=150) => typeof x==='string' ? x.trim().slice(0,n) : '';
const norm = s => String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase();
const a1 = title => "'"+title.replace(/'/g,"''")+"'";

async function findTemplates(sheets, spreadsheetId) {
  const meta = await sheets.spreadsheets.get({spreadsheetId,fields:'sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))'});
  const result={};
  const tabs=meta.data.sheets||[];
  const heads=await sheets.spreadsheets.values.batchGet({spreadsheetId,ranges:tabs.map(t=>`${a1(t.properties.title)}!A1:L12`)});
  for(const [n,sheet] of tabs.entries()){
    const title=sheet.properties.title;
    const text=norm((heads.data.valueRanges?.[n]?.values||[]).flat().join(' '));
    for(const letter of ['B','C','D']){
      if(new RegExp(`bang\\s+${letter.toLowerCase()}\\b`).test(text)){
        if(result[letter])throw new Error(`Nhiều tab cùng là Bảng ${letter}.`);
        result[letter]={id:sheet.properties.sheetId,title,letter,cols:sheet.properties.gridProperties.columnCount};
      }
    }
  }
  return result;
}

async function writeToTemplate(sheets, spreadsheetId, target, d) {
  const range=`${a1(target.title)}!1:1000`;
  const response=await sheets.spreadsheets.values.get({spreadsheetId,range});
  const rows=response.data.values||[];
  const contains=(row,word)=>row.some(cell=>norm(cell).includes(norm(word)));
  const header=rows.findIndex(r=>contains(r,'Tiếng Việt')&&contains(r,'Tiếng Anh'));
  const note=rows.findIndex((r,i)=>i>header&&contains(r,'Lưu ý'));
  if(header<0||note<0||note<=header+1)throw new Error(`Không xác định được vùng dữ liệu ở tab ${target.title}.`);
  const occupied=[];
  for(let i=header+1;i<note;i++)if(clean(rows[i]?.[1]))occupied.push(i);
  const existing=occupied.some(i=>{
    const r=rows[i];
    return norm(r[1])===norm(d.hoTen)&&String(r[7]||'').trim()===d.lop&&
      String(r[3]||'').trim()===String(Number(d.ngaySinh.slice(8,10)))&&
      String(r[4]||'').trim()===String(Number(d.ngaySinh.slice(5,7)))&&
      String(r[5]||'').trim()===d.ngaySinh.slice(0,4);
  });
  if(existing)return {duplicate:true};
  if(occupied.length>=TOI_DA[target.letter])return {full:`Bảng ${target.letter} đã đủ số lượng.`};
  if(target.letter==='C'&&occupied.filter(i=>norm(rows[i][12]).trim()===norm(d.mon)).length>=TOI_DA_MON)
    return {full:`Môn ${d.mon} đã đủ ${TOI_DA_MON} học sinh.`};
  // Còn chỗ: trả về hàm ghi, chỉ gọi khi mọi bảng đã qua kiểm tra
  return {ghi:async()=>{
  // Chèn dòng mới và ghi dữ liệu trong CÙNG một batchUpdate (nguyên tử),
  // nên nhiều người gửi cùng lúc không thể ghi đè lên nhau.
  let index=note;
  for(let i=header+1;i<note;i++)if(!clean(rows[i]?.[1])){index=i;break;}
  const [year,month,day]=d.ngaySinh.split('-').map(Number);
  const cell=v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}});
  const values=[
    {userEnteredValue:{formulaValue:`=ROW()-${header+1}`}}, // STT tự đánh số
    ...[d.hoTen,d.gioiTinh,day,month,year,'',d.lop,d.email,d.sdt,
      d.ngonNgu==='Tiếng Việt'?'X':'',d.ngonNgu==='Tiếng Anh'?'X':'',
      ...(target.letter==='C'?[d.mon]:[])].map(cell) // cột M: môn thi Bảng C
  ];
  await sheets.spreadsheets.batchUpdate({spreadsheetId,requestBody:{requests:[
    // thêm cột M nếu tab chưa có
    ...(target.letter==='C'&&target.cols<13?[{appendDimension:{sheetId:target.id,dimension:'COLUMNS',length:13-target.cols}}]:[]),
    {insertDimension:{range:{sheetId:target.id,dimension:'ROWS',startIndex:index,endIndex:index+1},inheritFromBefore:index>header+1}},
    {updateCells:{start:{sheetId:target.id,rowIndex:index,columnIndex:0},rows:[{values}],fields:'userEnteredValue'}}
  ]}});
  }};
}

export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({ok:false,error:'Chỉ hỗ trợ POST.'});
  if(Number(req.headers['content-length']||0)>8192)return res.status(413).json({ok:false,error:'Dữ liệu quá lớn.'});
  try{
    const input=typeof req.body==='string'?JSON.parse(req.body):req.body;
    if(!input||typeof input!=='object'||Array.isArray(input))return res.status(400).json({ok:false,error:'Dữ liệu không hợp lệ.'});
    const d={hoTen:clean(input.hoTen,100),gioiTinh:clean(input.gioiTinh),ngaySinh:clean(input.ngaySinh),lop:clean(input.lop),email:clean(input.email),sdt:clean(input.sdt),ngonNgu:clean(input.ngonNgu),mon:clean(input.mon)};
    const date=new Date(d.ngaySinh+'T00:00:00Z');
    if(d.hoTen.length<2||!['Nam','Nữ'].includes(d.gioiTinh)||!/^\d{4}-\d{2}-\d{2}$/.test(d.ngaySinh)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==d.ngaySinh||date>new Date()||!CLASSES.has(d.lop)||!['Tiếng Việt','Tiếng Anh'].includes(d.ngonNgu))return res.status(400).json({ok:false,error:'Vui lòng kiểm tra thông tin bắt buộc.'});
    if(d.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email))return res.status(400).json({ok:false,error:'Email không hợp lệ.'});
    if(d.sdt&&!/^0\d{9}$/.test(d.sdt))return res.status(400).json({ok:false,error:'Số điện thoại không hợp lệ.'});
    const senior=Number.parseInt(d.lop,10)>=10;
    const selected=Array.isArray(input.bang)?[...new Set(input.bang.filter(v=>v==='C'||v==='D'))]:[];
    if(senior&&!selected.length)return res.status(400).json({ok:false,error:'Chọn ít nhất một bảng thi.'});
    const boards=senior?selected:['B'];
    if(boards.includes('C')&&!MON.includes(d.mon))return res.status(400).json({ok:false,error:'Vui lòng chọn môn thi Bảng C.'});
    const {GOOGLE_SHEET_ID,GOOGLE_SERVICE_ACCOUNT_EMAIL,GOOGLE_PRIVATE_KEY}=process.env;
    if(!GOOGLE_SHEET_ID||!GOOGLE_SERVICE_ACCOUNT_EMAIL||!GOOGLE_PRIVATE_KEY)throw new Error('Missing Google Sheets credentials');
    const auth=new google.auth.JWT({email:GOOGLE_SERVICE_ACCOUNT_EMAIL,key:GOOGLE_PRIVATE_KEY.replace(/\\n/g,'\n'),scopes:['https://www.googleapis.com/auth/spreadsheets']});
    const sheets=google.sheets({version:'v4',auth});
    const targets=await findTemplates(sheets,GOOGLE_SHEET_ID);
    for(const board of boards)if(!targets[board])throw new Error(`Không tìm thấy tab mẫu Bảng ${board}.`);
    const kq=await xepHang(async()=>{
      const plans=[];
      for(const board of boards){
        const r=await writeToTemplate(sheets,GOOGLE_SHEET_ID,targets[board],d);
        if(r.full)return {full:r.full};
        plans.push({board,...r});
      }
      for(const p of plans)if(p.ghi)await p.ghi();
      return {results:plans.map(p=>({board:p.board,duplicate:!!p.duplicate}))};
    });
    if(kq.busy)return res.status(503).json({ok:false,error:'Đang có nhiều người đăng ký. Vui lòng bấm gửi lại sau ít giây.'});
    if(kq.full)return res.status(409).json({ok:false,error:kq.full});
    const results=kq.results;
    return res.status(200).json({ok:true,ten:d.hoTen,boards:results});
  }catch(err){console.error('Registration error',err.message);return res.status(500).json({ok:false,error:'Chưa lưu được đăng ký. Vui lòng thử lại sau.'});}
}
