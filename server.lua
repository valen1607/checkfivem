local ESX, QBCore, Framework
local RES = GetCurrentResourceName()

math.randomseed(os.time())

CreateThread(function()
    local fw = Config.Framework
    if fw == 'auto' then
        if GetResourceState('qb-core') == 'started' then
            fw = 'qb'
        elseif GetResourceState('es_extended') == 'started' then
            fw = 'esx'
        end
    end

    if fw == 'qb' then
        QBCore = exports['qb-core']:GetCoreObject()
    elseif fw == 'esx' then
        ESX = exports['es_extended']:getSharedObject()
    else
        print('^1[gang_attendance] ไม่พบ ESX หรือ QBCore^7')
        return
    end
    Framework = fw
    print(('^2[gang_attendance] ใช้ framework: %s^7'):format(fw))

end)

-- ปิดรายการค้างจากครั้งก่อน (เช่น เซิร์ฟเวอร์ restart)
MySQL.ready(function()
    MySQL.update('UPDATE gang_attendance SET checkout_ts = checkin_ts, duration = 0 WHERE checkout_ts IS NULL')
end)

local active = {} -- [identifier] = { rowId, gang, start, name, src }

---------------------------------------------------------------- helpers

local function getPlayer(src)
    if Framework == 'qb' then
        local p = QBCore.Functions.GetPlayer(src)
        if not p then return end
        local d = p.PlayerData
        return {
            id   = d.citizenid,
            name = (d.charinfo.firstname or '') .. ' ' .. (d.charinfo.lastname or ''),
            gang = d.gang and d.gang.name or 'none',
        }
    elseif Framework == 'esx' then
        local p = ESX.GetPlayerFromId(src)
        if not p then return end
        return {
            id   = p.identifier,
            name = p.getName and p.getName() or GetPlayerName(src),
            gang = p.job and p.job.name or 'none',
        }
    end
end

local function fmtDuration(sec)
    local h = math.floor(sec / 3600)
    local m = math.floor((sec % 3600) / 60)
    local s = sec % 60
    return ('%d ชม. %d นาที %d วิ'):format(h, m, s)
end

local function notify(src, msg)
    if src and src > 0 then
        TriggerClientEvent('gang_attendance:notify', src, msg)
    end
end

local function imgUrl(file)
    if not file or Config.PublicUrl == '' then return nil end
    return ('%s/%s/img/%s'):format(Config.PublicUrl, RES, file)
end

local function sendLog(gangKey, title, fields, image)
    local g = Config.Gangs[gangKey]
    if not g then return end
    local url = (g.webhook and g.webhook ~= '') and g.webhook or Config.DefaultWebhook
    if not url or url == '' then return end

    local embed = {
        title     = title,
        color     = g.color or 3447003,
        fields    = fields,
        footer    = { text = 'แก๊ง: ' .. g.label },
        timestamp = os.date('!%Y-%m-%dT%H:%M:%SZ'),
    }
    if image then embed.image = { url = image } end

    PerformHttpRequest(url, function() end, 'POST', json.encode({
        username = Config.BotName,
        embeds   = { embed },
    }), { ['Content-Type'] = 'application/json' })
end

---------------------------------------------------------------- base64 + screenshot

local B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
local lookup = {}
for i = 1, #B64 do lookup[B64:byte(i)] = i - 1 end

local function b64decode(s)
    s = s:gsub('[^%w%+/]', '')
    local out, len, i = {}, #s, 1
    while i + 3 <= len do
        local a, b, c, d = s:byte(i, i + 3)
        local v = (lookup[a] << 18) | (lookup[b] << 12) | (lookup[c] << 6) | lookup[d]
        out[#out + 1] = string.char((v >> 16) & 255, (v >> 8) & 255, v & 255)
        i = i + 4
    end
    local rem = len - i + 1
    if rem == 2 then
        local a, b = s:byte(i, i + 1)
        local v = (lookup[a] << 18) | (lookup[b] << 12)
        out[#out + 1] = string.char((v >> 16) & 255)
    elseif rem == 3 then
        local a, b, c = s:byte(i, i + 2)
        local v = (lookup[a] << 18) | (lookup[b] << 12) | (lookup[c] << 6)
        out[#out + 1] = string.char((v >> 16) & 255, (v >> 8) & 255)
    end
    return table.concat(out)
end

local function randomId()
    local t = {}
    for i = 1, 16 do t[i] = ('%x'):format(math.random(0, 15)) end
    return table.concat(t)
end

-- cb(filename | nil)
local function takeShot(src, cb)
    if not src or not Config.Screenshot.enabled
        or GetResourceState('screenshot-basic') ~= 'started' then
        return cb(nil)
    end

    local done = false
    SetTimeout(10000, function()
        if not done then done = true cb(nil) end
    end)

    exports['screenshot-basic']:requestClientScreenshot(src, {
        encoding = 'jpg',
        quality  = Config.Screenshot.quality,
    }, function(err, data)
        if done then return end
        done = true
        if err or not data then return cb(nil) end

        local b64 = data:gsub('^data:image/%w+;base64,', '')
        local bin = b64decode(b64)
        local name = ('shot_%s.jpg'):format(randomId())
        local ok = SaveResourceFile(RES, name, bin, #bin)
        cb(ok and name or nil)
    end)
end

---------------------------------------------------------------- check in / out

local function doCheckin(src)
    local p = getPlayer(src)
    if not p then return end

    if not Config.Gangs[p.gang] then
        return notify(src, '❌ คุณไม่ได้อยู่ในแก๊งที่เปิดระบบเช็คชื่อ')
    end
    if active[p.id] then
        return notify(src, '⚠️ คุณเช็คชื่อเข้างานอยู่แล้ว')
    end

    local now = os.time()
    local s = { gang = p.gang, start = now, name = p.name, src = src }
    active[p.id] = s -- กันกดซ้ำระหว่างรอถ่ายรูป

    takeShot(src, function(file)
        s.rowId = MySQL.insert.await(
            'INSERT INTO gang_attendance (identifier, name, gang, checkin_ts, checkin_img) VALUES (?, ?, ?, ?, ?)',
            { p.id, p.name, p.gang, now, file }
        )

        notify(src, '✅ เช็คชื่อเข้างานเรียบร้อย')
        sendLog(p.gang, '🟢 เข้างาน', {
            { name = 'ชื่อตัวละคร', value = p.name, inline = true },
            { name = 'ID ผู้เล่น',  value = tostring(src), inline = true },
            { name = 'เวลาเข้า',    value = os.date('%d/%m/%Y %H:%M:%S', now), inline = false },
        }, imgUrl(file))
    end)
end

local function finishCheckout(id, s, reason, src, file)
    local now = os.time()
    local duration = now - s.start
    MySQL.update(
        'UPDATE gang_attendance SET checkout_ts = ?, duration = ?, checkout_img = ? WHERE id = ?',
        { now, duration, file, s.rowId }
    )
    active[id] = nil

    notify(src, '🔴 เช็คชื่อออกงานแล้ว ทำงานไป ' .. fmtDuration(duration))
    sendLog(s.gang, '🔴 ออกงาน', {
        { name = 'ชื่อตัวละคร', value = s.name, inline = true },
        { name = 'ระยะเวลา',    value = fmtDuration(duration), inline = true },
        { name = 'สาเหตุ',      value = reason or 'ออกงานปกติ', inline = false },
    }, imgUrl(file))
end

local function doCheckout(id, reason, src, withShot)
    local s = active[id]
    if not s then
        return notify(src, '⚠️ คุณยังไม่ได้เช็คชื่อเข้างาน')
    end
    if not s.rowId then
        return notify(src, '⏳ รอสักครู่ ระบบกำลังบันทึกการเข้างาน')
    end

    if withShot then
        s.closing = true
        takeShot(src, function(file) finishCheckout(id, s, reason, src, file) end)
    else
        finishCheckout(id, s, reason, src, nil)
    end
end

---------------------------------------------------------------- commands

RegisterCommand(Config.Commands.checkin, function(src)
    if src == 0 then return end
    doCheckin(src)
end, false)

RegisterCommand(Config.Commands.checkout, function(src)
    if src == 0 then return end
    local p = getPlayer(src)
    if not p then return end
    local s = active[p.id]
    if s and s.closing then return end
    doCheckout(p.id, nil, src, true)
end, false)

RegisterCommand(Config.Commands.mytime, function(src)
    if src == 0 then return end
    local p = getPlayer(src)
    if not p then return end

    local since = os.time() - 7 * 86400
    local total = MySQL.scalar.await(
        'SELECT COALESCE(SUM(duration), 0) FROM gang_attendance WHERE identifier = ? AND checkin_ts >= ?',
        { p.id, since }
    ) or 0

    local cur = active[p.id]
    if cur then total = total + (os.time() - cur.start) end

    notify(src, '🕒 ชั่วโมงสะสม 7 วันล่าสุด: ' .. fmtDuration(total))
end, false)

AddEventHandler('playerDropped', function(reason)
    if not Config.AutoCheckoutOnDrop then return end
    local src = source
    for id, s in pairs(active) do
        if s.src == src and s.rowId and not s.closing then
            finishCheckout(id, s, 'ออกจากเกม (' .. (reason or 'ไม่ทราบสาเหตุ') .. ')', nil, nil)
            break
        end
    end
end)

---------------------------------------------------------------- web dashboard (Discord login)

local D = Config.Discord
local UA = 'DiscordBot (gang_attendance, 2.1)'
local BASE = '/' .. RES .. '/'
local COOKIE = 'ga_session'
local COOKIE_PATH = '/' .. RES
local SESSION_TTL = 24 * 3600

local sessions = {} -- [token] = { id, name, all, gangs, exp }
local states   = {} -- [state] = exp

local function urlencode(s)
    return (tostring(s):gsub('[^%w%-_%.~]', function(c) return ('%%%02X'):format(c:byte()) end))
end

local function redirectUri()
    return Config.PublicUrl .. BASE .. 'auth/callback'
end

local function reply(res, code, ctype, body, headers)
    local h = headers or {}
    h['Content-Type'] = ctype
    res.writeHead(code, h)
    res.send(body)
end

local function redirect(res, url, headers)
    local h = headers or {}
    h['Location'] = url
    res.writeHead(302, h)
    res.send('')
end

local function page(res, code, msg)
    reply(res, code, 'text/html; charset=utf-8',
        ('<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="background:#0f1115;color:#e8eaee;font-family:sans-serif;text-align:center;padding-top:20vh"><h2>%s</h2><p><a style="color:#5b8cff" href="%s">กลับหน้าแรก</a></p></body>'):format(msg, BASE))
end

local function parseQuery(q)
    local t = {}
    for k, v in (q or ''):gmatch('([^&=]+)=([^&]*)') do t[k] = v end
    return t
end

local function getSession(req)
    local ck = req.headers['cookie'] or req.headers['Cookie'] or ''
    local token = ck:match(COOKIE .. '=(%x+)')
    local s = token and sessions[token]
    if s and s.exp > os.time() then return s, token end
    if token then sessions[token] = nil end
end

-- คืนค่า: เห็นทุกแก๊งไหม, ตารางแก๊งที่เห็นได้, มีสิทธิ์เข้าไหม
local function computePerms(userId, roles)
    local set = {}
    for _, r in ipairs(roles or {}) do set[r] = true end

    local all = false
    for _, u in ipairs(D.AdminUsers or {}) do if u == userId then all = true end end
    for _, r in ipairs(D.AdminRoles or {}) do if set[r] then all = true end end

    local gangs = {}
    for k, g in pairs(Config.Gangs) do
        if g.roleId and g.roleId ~= '' and set[g.roleId] then gangs[k] = true end
    end
    return all, gangs, (all or next(gangs) ~= nil)
end

local function handleCallback(res, q)
    if not q.state or not states[q.state] or states[q.state] < os.time() then
        return page(res, 400, 'ลิงก์หมดอายุ กรุณาเข้าสู่ระบบใหม่')
    end
    states[q.state] = nil
    if not q.code then
        return page(res, 400, 'ยกเลิกการเข้าสู่ระบบ')
    end

    local body = ('client_id=%s&client_secret=%s&grant_type=authorization_code&code=%s&redirect_uri=%s'):format(
        urlencode(D.ClientId), urlencode(D.ClientSecret), urlencode(q.code), urlencode(redirectUri()))

    PerformHttpRequest('https://discord.com/api/v10/oauth2/token', function(status, resp)
        local tok = status == 200 and json.decode(resp) or nil
        if not tok or not tok.access_token then
            return page(res, 400, 'เข้าสู่ระบบ Discord ไม่สำเร็จ')
        end

        local auth = { ['Authorization'] = 'Bearer ' .. tok.access_token, ['User-Agent'] = UA }

        PerformHttpRequest('https://discord.com/api/v10/users/@me', function(st2, r2)
            local user = st2 == 200 and json.decode(r2) or nil
            if not user then
                return page(res, 400, 'อ่านข้อมูลผู้ใช้ Discord ไม่ได้')
            end

            local function finish(roles)
                local all, gangs, ok = computePerms(user.id, roles)
                if not ok then
                    return page(res, 403, 'คุณไม่มีสิทธิ์เข้าใช้งานหน้านี้')
                end
                local token = randomId() .. randomId()
                sessions[token] = {
                    id    = user.id,
                    name  = user.global_name or user.username,
                    all   = all,
                    gangs = gangs,
                    exp   = os.time() + SESSION_TTL,
                }
                redirect(res, BASE, {
                    ['Set-Cookie'] = ('%s=%s; Path=%s; Max-Age=%d; HttpOnly; SameSite=Lax'):format(COOKIE, token, COOKIE_PATH, SESSION_TTL)
                })
            end

            if D.GuildId and D.GuildId ~= '' then
                PerformHttpRequest(('https://discord.com/api/v10/users/@me/guilds/%s/member'):format(D.GuildId), function(st3, r3)
                    local m = st3 == 200 and json.decode(r3) or nil
                    finish(m and m.roles or {})
                end, 'GET', '', auth)
            else
                finish({})
            end
        end, 'GET', '', auth)
    end, 'POST', body, {
        ['Content-Type'] = 'application/x-www-form-urlencoded',
        ['User-Agent']   = UA,
    })
end

SetHttpHandler(function(req, res)
    local path, qs = (req.path or '/'):match('^([^?]*)%??(.*)$')
    if path == '' then path = '/' end
    local q = parseQuery(qs)

    -- หน้าเว็บ
    if path == '/' then
        local html = LoadResourceFile(RES, 'index.html')
        return reply(res, html and 200 or 404, 'text/html; charset=utf-8', html or 'index.html not found')
    end

    -- รูปภาพ (ชื่อไฟล์สุ่ม เดาไม่ได้)
    local file = path:match('^/img/(shot_%x+%.jpg)$')
    if file then
        local data = LoadResourceFile(RES, file)
        return reply(res, data and 200 or 404, 'image/jpeg', data or 'not found')
    end

    -- เริ่มล็อคอิน Discord
    if path == '/login' then
        if not D.ClientId or D.ClientId == '' or Config.PublicUrl == '' then
            return page(res, 500, 'ยังไม่ได้ตั้งค่า Discord Login ใน config.lua')
        end
        local now = os.time()
        for k, exp in pairs(states) do
            if exp < now then states[k] = nil end
        end
        local state = randomId() .. randomId()
        states[state] = now + 600
        local url = ('https://discord.com/oauth2/authorize?client_id=%s&redirect_uri=%s&response_type=code&scope=%s&state=%s'):format(
            urlencode(D.ClientId), urlencode(redirectUri()), urlencode('identify guilds.members.read'), state)
        return redirect(res, url)
    end

    if path == '/auth/callback' then
        return handleCallback(res, q)
    end

    if path == '/logout' then
        local _, token = getSession(req)
        if token then sessions[token] = nil end
        return redirect(res, BASE, {
            ['Set-Cookie'] = ('%s=; Path=%s; Max-Age=0; HttpOnly; SameSite=Lax'):format(COOKIE, COOKIE_PATH)
        })
    end

    -- API (ต้องล็อคอิน และเห็นเฉพาะแก๊งที่มีสิทธิ์)
    if path == '/api/logs' then
        local s = getSession(req)
        if not s then
            return reply(res, 401, 'application/json', json.encode({ error = 'unauthorized' }))
        end

        local days = math.min(tonumber(q.days) or 7, 90)
        local since = os.time() - days * 86400

        MySQL.query(
            'SELECT id, name, gang, checkin_ts, checkout_ts, duration, checkin_img, checkout_img ' ..
            'FROM gang_attendance WHERE checkin_ts >= ? ORDER BY checkin_ts DESC LIMIT 1000',
            { since },
            function(rows)
                local logs, online, gangs = {}, {}, {}

                for _, r in ipairs(rows or {}) do
                    if s.all or s.gangs[r.gang] then logs[#logs + 1] = r end
                end
                for _, a in pairs(active) do
                    if s.all or s.gangs[a.gang] then
                        online[#online + 1] = { name = a.name, gang = a.gang, start = a.start }
                    end
                end
                for k, g in pairs(Config.Gangs) do
                    if s.all or s.gangs[k] then gangs[k] = g.label end
                end

                reply(res, 200, 'application/json', json.encode({
                    now = os.time(), user = s.name,
                    logs = logs, online = online, gangs = gangs,
                }))
            end
        )
        return
    end

    reply(res, 404, 'text/plain', 'not found')
end)
