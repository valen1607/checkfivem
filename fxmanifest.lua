fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'gang_attendance'
description 'ระบบเช็คชื่อแก๊ง + Discord log + เว็บแดชบอร์ด + ภาพหน้าจอ'
version '2.0.0'

dependencies {
    'oxmysql',
    'screenshot-basic',
}

shared_script 'config.lua'

server_scripts {
    '@oxmysql/lib/MySQL.lua',
    'server.lua'
}

client_script 'client.lua'
