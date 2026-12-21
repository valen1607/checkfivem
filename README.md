# gang_attendance

ระบบเช็คชื่อแก๊งสำหรับ FiveM (ESX / QBCore)

- เช็คชื่อเข้า/ออกงานด้วยคำสั่งในเกม
- แคปภาพหน้าจอผู้เล่นตอนเช็คชื่อ
- ส่ง log เข้า Discord (แยก webhook ตามแก๊งได้)
- เว็บแดชบอร์ดดูประวัติ ชั่วโมงสะสม และรูป

## สิ่งที่ต้องมี

- [oxmysql](https://github.com/overextended/oxmysql)
- [screenshot-basic](https://github.com/citizenfx/screenshot-basic)
- ESX หรือ QBCore

## ติดตั้ง

1. วางโฟลเดอร์นี้ใน `resources` ชื่อ `gang_attendance`
2. รัน `install.sql` ในฐานข้อมูล
   (ถ้าเคยติดตั้งเวอร์ชันเก่า ให้รัน `ALTER TABLE` ที่ท้ายไฟล์แทน)
3. แก้ `config.lua`
   - `Config.Gangs` ใส่ชื่อแก๊ง (QBCore = ชื่อ gang, ESX = ชื่อ job)
   - `Config.DefaultWebhook` ใส่ Discord webhook
   - `Config.PublicUrl` เช่น `https://domain.com` หรือ `http://IP:30120`
   - `Config.Discord` ตั้งค่าล็อคอินเว็บด้วย Discord (ดูหัวข้อด้านล่าง)
   - `roleId` ในแต่ละแก๊ง ใส่ ID ยศ Discord ของแก๊งนั้น
4. เพิ่มใน `server.cfg` (เรียงตามนี้)

```
ensure oxmysql
ensure screenshot-basic
ensure gang_attendance
```

## คำสั่งในเกม

| คำสั่ง | หน้าที่ |
| --- | --- |
| `/checkin` | เข้างาน |
| `/checkout` | ออกงาน |
| `/gangtime` | ดูชั่วโมงสะสม 7 วันล่าสุด |

เปลี่ยนชื่อคำสั่งได้ที่ `Config.Commands`

## เว็บแดชบอร์ด

เปิดที่ `<PublicUrl>/gang_attendance/` แล้วกด **เข้าสู่ระบบด้วย Discord**

### ตั้งค่า Discord Login

1. ไป https://discord.com/developers/applications แล้วสร้าง Application
2. เมนู **OAuth2** คัดลอก `Client ID` และ `Client Secret` ใส่ `Config.Discord`
3. ที่ **OAuth2 > Redirects** เพิ่ม `<PublicUrl>/gang_attendance/auth/callback`
   (ต้องตรงกับ `Config.PublicUrl` เป๊ะ)
4. ใส่ `GuildId` (ID เซิร์ฟเวอร์ Discord) เพื่อให้ระบบตรวจยศ
   (เปิด Developer Mode ใน Discord แล้วคลิกขวา > Copy ID)

### สิทธิ์การเข้าถึง

- มียศที่อยู่ใน `AdminRoles` หรือ ID อยู่ใน `AdminUsers` → เห็นทุกแก๊ง
- มียศตาม `roleId` ของแก๊ง → เห็นเฉพาะแก๊งตัวเอง
- คนอื่นเข้าไม่ได้

- ดูคนที่กำลังเข้างาน
- สรุปชั่วโมงรายคน
- ประวัติเข้า/ออก พร้อมรูป
- กรองตามแก๊ง ช่วงวัน และชื่อ

## หมายเหตุ

- รูปถูกเก็บในโฟลเดอร์ resource เป็น `shot_xxxx.jpg`
- ถ้าผู้เล่นหลุดเกม ระบบเช็คเอาท์ให้อัตโนมัติ (ไม่มีรูป)
- เว็บใช้ HTTP ธรรมดา ถ้าเปิดให้คนนอกใช้ควรทำผ่านโดเมน + HTTPS
- **อย่าอัปโหลด webhook, Client Secret และ IP จริงขึ้น GitHub**
