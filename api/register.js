import { google } from 'googleapis';

const CLASSES = new Set('6N 6T 6V01 6V02 6V1 6V2 6V3 6V4 6V5 6V6 6V7 7N 7T 7V01 7V02 7V1 7V2 7V3 7V4 7V5 7V6 8N 8T 8V01 8V02 8V1 8V2 8V3 8V4 8V5 9N 9T 9V01 9V02 9V1 9V2 9V3 9V4 9V5 10D01 10D4 10D5 10I0 10I1 10I2 10I3 10I4 10V1 10V2 11D3 11D4 11I0 11I1 11I2 11I3 11V1 11V2 12D01 12D4 12D5 12D6 12I0 12I1 12I2 12I3 12V1 12V2'.split(' '));
const clean = (v, max=100) => typeof v === 'string' ? v.trim().slice(0,max) : '';
// Avoid spreadsheet formula injection even if someone manually changes input later.
const safe = value => /^[=+@\-\t\r]/.test(value) ? "'"+value : value;

export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({ok:false,error:'Phương thức không được hỗ trợ.'});}
  const size=Number(req.headers['content-length']||0);
  if(size>8192)return res.status(413).json({ok:false,error:'Dữ liệu quá lớn.'});
  try{
    const d=typeof req.body==='string'?JSON.parse(req.body):req.body;
    if(!d||typeof d!=='object'||Array.isArray(d))return res.status(400).json({ok:false,error:'Dữ liệu không hợp lệ.'});
    const hoTen=clean(d.hoTen),gioiTinh=clean(d.gioiTinh),ngaySinh=clean(d.ngaySinh),lop=clean(d.lop),ngonNgu=clean(d.ngonNgu);
    const email=clean(d.email,150),sdt=clean(d.sdt,20);
    const bang=Array.isArray(d.bang)?[...new Set(d.bang.filter(v=>v==='C'||v==='D'))]:[];
    const senior=Number.parseInt(lop,10)>=10;
    const date=new Date(ngaySinh+'T00:00:00Z');
    const validDate=/^\d{4}-\d{2}-\d{2}$/.test(ngaySinh)&&!Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===ngaySinh&&date<=new Date();
    if(hoTen.length<2||!['Nam','Nữ'].includes(gioiTinh)||!validDate||!CLASSES.has(lop)||!['Tiếng Việt','Tiếng Anh'].includes(ngonNgu))return res.status(400).json({ok:false,error:'Vui lòng kiểm tra thông tin bắt buộc.'});
    if(senior&&!bang.length)return res.status(400).json({ok:false,error:'Vui lòng chọn ít nhất một bảng thi.'});
    if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({ok:false,error:'Email không hợp lệ.'});
    if(sdt&&!/^0\d{9}$/.test(sdt))return res.status(400).json({ok:false,error:'Số điện thoại phải có 10 chữ số, bắt đầu bằng 0.'});
    const {GOOGLE_SHEET_ID,GOOGLE_SERVICE_ACCOUNT_EMAIL,GOOGLE_PRIVATE_KEY,GOOGLE_SHEET_TAB=''}=process.env;
    if(!GOOGLE_SHEET_ID||!GOOGLE_SERVICE_ACCOUNT_EMAIL||!GOOGLE_PRIVATE_KEY)throw new Error('Missing Google Sheets credentials');
    const auth=new google.auth.JWT({email:GOOGLE_SERVICE_ACCOUNT_EMAIL,key:GOOGLE_PRIVATE_KEY.replace(/\\n/g,'\n'),scopes:['https://www.googleapis.com/auth/spreadsheets']});
    const sheets=google.sheets({version:'v4',auth});
    const now=new Date().toLocaleString('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'});
    const row=[now,hoTen,gioiTinh,ngaySinh,lop,email,sdt,senior?bang.join(', '):'B',ngonNgu].map(x=>safe(String(x)));
    const tab=GOOGLE_SHEET_TAB ? "'"+GOOGLE_SHEET_TAB.replace(/'/g,"''")+"'!A:I" : "A:I";
    await sheets.spreadsheets.values.append({spreadsheetId:GOOGLE_SHEET_ID,range:tab,valueInputOption:'RAW',insertDataOption:'INSERT_ROWS',requestBody:{values:[row]}});
    return res.status(200).json({ok:true,ten:hoTen});
  }catch(err){console.error('Registration error',err.message);return res.status(500).json({ok:false,error:'Chưa lưu được đăng ký. Vui lòng thử lại sau.'});}
}
