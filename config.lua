Config = {}

-- 'auto' = ตรวจจับเอง | 'esx' | 'qb'
Config.Framework = 'auto'

-- คำสั่งในเกม
Config.Commands = {
    checkin  = 'checkin',   -- เข้างาน
    checkout = 'checkout',  -- ออกงาน
    mytime   = 'gangtime',  -- ดูชั่วโมงสะสม 7 วันล่าสุด
}

-- เช็คเอาท์อัตโนมัติเมื่อผู้เล่นหลุด/ออกเกม (ไม่มีรูปตอนหลุด)
Config.AutoCheckoutOnDrop = true

-- ถ่ายภาพหน้าจอผู้เล่นตอนเช็คชื่อ (ต้องมี resource screenshot-basic)
Config.Screenshot = {
    enabled = true,
    quality = 0.6, -- 0.1 - 1.0 ยิ่งสูงไฟล์ยิ่งใหญ่
}

-- ที่อยู่เซิร์ฟเวอร์ที่คนภายนอกเข้าถึงได้ (ไม่ต้องมี / ท้าย)
-- เช่น 'http://123.45.67.89:30120' หรือ 'https://domain.com'
-- ใช้สำหรับ Discord Login และให้ Discord แสดงรูปใน embed
Config.PublicUrl = ''

-- ล็อคอินเว็บด้วย Discord (สร้างแอปที่ https://discord.com/developers/applications)
-- ใน OAuth2 > Redirects ให้เพิ่ม:  <PublicUrl>/gang_attendance/auth/callback
Config.Discord = {
    ClientId     = '',
    ClientSecret = '',   -- ห้ามเผยแพร่/อัปขึ้น GitHub

    -- ID ของเซิร์ฟเวอร์ Discord (ใช้ตรวจยศ) เว้นว่าง = ใช้ได้เฉพาะ AdminUsers
    GuildId      = '',

    -- เห็นข้อมูลทุกแก๊ง: ใส่ ID ยศ หรือ ID ผู้ใช้ (เป็นตัวหนังสือในเครื่องหมายคำพูด)
    AdminRoles   = { --[[ '123456789012345678' ]] },
    AdminUsers   = { --[[ '123456789012345678' ]] },
}

-- Webhook เริ่มต้น (ใช้เมื่อแก๊งไม่ได้ตั้ง webhook เฉพาะ)
Config.DefaultWebhook = 'https://discord.com/api/webhooks/ใส่ลิงก์ของคุณ'

Config.BotName = 'ระบบเช็คชื่อแก๊ง'

-- key    = ชื่อ gang (QBCore) หรือชื่อ job (ESX) ที่ใช้เป็นแก๊ง
-- color  = สี embed (เลขฐานสิบ)
-- roleId = ID ยศ Discord ของแก๊งนี้ คนที่มียศจะเห็นเฉพาะข้อมูลแก๊งตัวเอง (เว้นว่างได้)
Config.Gangs = {
    ballas = {
        label   = 'Ballas',
        webhook = '',        -- เว้นว่าง = ใช้ DefaultWebhook
        color   = 10181046,
        roleId  = '',
    },
    vagos = {
        label   = 'Vagos',
        webhook = '',
        color   = 16776960,
        roleId  = '',
    },
    families = {
        label   = 'Families',
        webhook = '',
        color   = 5763719,
        roleId  = '',
    },
}
