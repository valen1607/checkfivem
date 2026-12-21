RegisterNetEvent('gang_attendance:notify', function(msg)
    if GetResourceState('qb-core') == 'started' then
        exports['qb-core']:GetCoreObject().Functions.Notify(msg, 'primary', 5000)
    elseif GetResourceState('es_extended') == 'started' then
        exports['es_extended']:getSharedObject().ShowNotification(msg)
    else
        TriggerEvent('chat:addMessage', { args = { 'เช็คชื่อ', msg } })
    end
end)
