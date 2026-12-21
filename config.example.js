// คัดลอกไฟล์นี้เป็น config.js แล้วแก้ค่าข้างใน (config.js ไม่ถูกอัปขึ้น GitHub)
module.exports = {
  port: 3000,

  // ที่อยู่เว็บที่คนเข้าถึงได้ (ไม่ต้องมี / ท้าย) เช่น 'https://check.example.com'
  publicUrl: 'http://localhost:3000',

  discord: {
    // สร้างแอปที่ https://discord.com/developers/applications
    // OAuth2 > Redirects ให้เพิ่ม:  <publicUrl>/auth/callback
    clientId: '',
    clientSecret: '',

    // ID เซิร์ฟเวอร์ Discord (ใช้ตรวจยศ)
    guildId: '',

    // (ไม่บังคับ) Bot token ใช้ดึงรายชื่อสมาชิกทุกคนที่มียศของแก๊ง
    // เพื่อให้ขึ้น "ไม่มา" กับคนที่ยังไม่เคยเข้าเว็บ
    // ต้องเชิญบอทเข้าเซิร์ฟเวอร์ และเปิด Server Members Intent ในหน้า Bot
    // ถ้าเว้นว่าง รายชื่อ "ไม่มา" จะมาจากคนที่เคยล็อคอินเข้าเว็บแล้วเท่านั้น
    botToken: '',

    // แอดมิน: เปิดรอบ/ดูข้อมูลได้ทุกแก๊ง (ใส่ ID ยศ หรือ ID ผู้ใช้ เป็นตัวหนังสือ)
    adminRoles: [],
    adminUsers: [],

    // Webhook เริ่มต้น (ใช้เมื่อแก๊งไม่ได้ตั้งของตัวเอง) เว้นว่างได้
    webhook: '',
  },

  botName: 'ระบบเช็คชื่อแก๊ง',
  timezone: 'Asia/Bangkok',
  maxImageMB: 5,

  // key = ชื่อภายใน (ภาษาอังกฤษ ไม่มีเว้นวรรค)
  // roleId       = ID ยศสมาชิกแก๊ง (คนที่ต้องเช็คชื่อ)
  // leaderRoleId = ID ยศหัวหน้า (เปิด/ปิดรอบ ดูรูป ลบรูปได้)
  // webhook      = ส่ง log เข้าห้อง Discord ของแก๊งนี้ (เว้นว่าง = ใช้ค่าเริ่มต้น)
  // color        = สีของ embed (เลขฐานสิบ)
  gangs: {
    ballas:   { label: 'Ballas',   roleId: '', leaderRoleId: '', webhook: '', color: 10181046 },
    vagos:    { label: 'Vagos',    roleId: '', leaderRoleId: '', webhook: '', color: 16776960 },
    families: { label: 'Families', roleId: '', leaderRoleId: '', webhook: '', color: 5763719 },
  },
};
