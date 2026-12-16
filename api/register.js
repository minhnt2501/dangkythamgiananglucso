import { google } from 'googleapis';

const CLASSES = new Set('6N 6T 6V01 6V02 6V1 6V2 6V3 6V4 6V5 6V6 6V7 7N 7T 7V01 7V02 7V1 7V2 7V3 7V4 7V5 7V6 8N 8T 8V01 8V02 8V1 8V2 8V3 8V4 8V5 9N 9T 9V01 9V02 9V1 9V2 9V3 9V4 9V5 10D01 10D4 10D5 10I0 10I1 10I2 10I3 10I4 10V1 10V2 11D3 11D4 11I0 11I1 11I2 11I3 11V1 11V2 12D01 12D4 12D5 12D6 12I0 12I1 12I2 12I3 12V1 12V2'.split(' '));
const clean = (x,n=150) => typeof x==='string' ? x.trim().slice(0,n) : '';
const safe = x => /^[=+@\-\t\r]/.test(String(x)) ? "'"+x : x;
const norm = s => String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase();
const a1 = title => "'"+title.replace(/'/g,"''")+"'";

async function findTemplates(sheets, spreadsheetId) {
  const meta = await sheets.spreadsheets.get({spreadsheetId,fields:'sheets(properties(sheetId,title,gridProperties(rowCount)))'});
  const result={};
  for(const sheet of meta.data.sheets||[]){
    const title=sheet.properties.title;
    const response=await sheets.spreadsheets.values.get({spreadsheetId,range:`${a1(title)}!A1:L12`});
    const text=norm((response.data.values||[]).flat().join(' '));
    for(const letter of ['B','C','D']){
      if(new RegExp(`bang\\s+${letter.toLowerCase()}\\b`).test(text)){
        if(result[letter])throw new Error(`Nhiều tab cùng là Bảng ${letter}.`);
        result[letter]={id:sheet.properties.sheetId,title};
      }
    }
  }
  return result;
}

async function writeToTemplate(sheets, spreadsheetId, target, d) {
  const range=`${a1(target.title)}!A1:L1000`;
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
  let index=-1;
  for(let i=header+1;i<note;i++)if(!clean(rows[i]?.[1])){index=i;break;}
  if(index<0){
    // Insert a row immediately before the note. Never append below the note or overwrite it.
    index=note;
    await sheets.spreadsheets.batchUpdate({spreadsheetId,requestBody:{requests:[{
      insertDimension:{range:{sheetId:target.id,dimension:'ROWS',startIndex:index,endIndex:index+1},inheritFromBefore:true}
    }]}});
  }
  const sequence=Math.max(0,...occupied.map(i=>Number(rows[i]?.[0])||0))+1;
  const [year,month,day]=d.ngaySinh.split('-').map(Number);
  const values=[sequence,safe(d.hoTen),d.gioiTinh,day,month,year,'',d.lop,safe(d.email),safe(d.sdt),d.ngonNgu==='Tiếng Việt'?'X':'',d.ngonNgu==='Tiếng Anh'?'X':''];
  await sheets.spreadsheets.values.update({spreadsheetId,range:`${a1(target.title)}!A${index+1}:L${index+1}`,valueInputOption:'RAW',requestBody:{values:[values]}});
  return {duplicate:false};
}

export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({ok:false,error:'Chỉ hỗ trợ POST.'});
  if(Number(req.headers['content-length']||0)>8192)return res.status(413).json({ok:false,error:'Dữ liệu quá lớn.'});
  try{
    const input=typeof req.body==='string'?JSON.parse(req.body):req.body;
    if(!input||typeof input!=='object'||Array.isArray(input))return res.status(400).json({ok:false,error:'Dữ liệu không hợp lệ.'});
    const d={hoTen:clean(input.hoTen,100),gioiTinh:clean(input.gioiTinh),ngaySinh:clean(input.ngaySinh),lop:clean(input.lop),email:clean(input.email),sdt:clean(input.sdt),ngonNgu:clean(input.ngonNgu)};
    const date=new Date(d.ngaySinh+'T00:00:00Z');
    if(d.hoTen.length<2||!['Nam','Nữ'].includes(d.gioiTinh)||!/^\d{4}-\d{2}-\d{2}$/.test(d.ngaySinh)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==d.ngaySinh||date>new Date()||!CLASSES.has(d.lop)||!['Tiếng Việt','Tiếng Anh'].includes(d.ngonNgu))return res.status(400).json({ok:false,error:'Vui lòng kiểm tra thông tin bắt buộc.'});
    if(d.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email))return res.status(400).json({ok:false,error:'Email không hợp lệ.'});
    if(d.sdt&&!/^0\d{9}$/.test(d.sdt))return res.status(400).json({ok:false,error:'Số điện thoại không hợp lệ.'});
    const senior=Number.parseInt(d.lop,10)>=10;
    const selected=Array.isArray(input.bang)?[...new Set(input.bang.filter(v=>v==='C'||v==='D'))]:[];
    if(senior&&!selected.length)return res.status(400).json({ok:false,error:'Chọn ít nhất một bảng thi.'});
    const boards=senior?selected:['B'];
    const {GOOGLE_SHEET_ID,GOOGLE_SERVICE_ACCOUNT_EMAIL,GOOGLE_PRIVATE_KEY}=process.env;
    if(!GOOGLE_SHEET_ID||!GOOGLE_SERVICE_ACCOUNT_EMAIL||!GOOGLE_PRIVATE_KEY)throw new Error('Missing Google Sheets credentials');
    const auth=new google.auth.JWT({email:GOOGLE_SERVICE_ACCOUNT_EMAIL,key:GOOGLE_PRIVATE_KEY.replace(/\\n/g,'\n'),scopes:['https://www.googleapis.com/auth/spreadsheets']});
    const sheets=google.sheets({version:'v4',auth});
    const targets=await findTemplates(sheets,GOOGLE_SHEET_ID);
    for(const board of boards)if(!targets[board])throw new Error(`Không tìm thấy tab mẫu Bảng ${board}.`);
    const results=[];
    for(const board of boards)results.push({board,...await writeToTemplate(sheets,GOOGLE_SHEET_ID,targets[board],d)});
    return res.status(200).json({ok:true,ten:d.hoTen,boards:results});
  }catch(err){console.error('Registration error',err.message);return res.status(500).json({ok:false,error:'Chưa lưu được đăng ký. Vui lòng thử lại sau.'});}
}
