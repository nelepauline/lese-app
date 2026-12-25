--[[
Lesezeit für KOReader: überträgt Markierungen, Notizen, Lesestand (EPUB) und Lesezeit
in den privaten GitHub-Gist, den die App Lesezeit für den Geräte-Abgleich nutzt.

- Schreibt nur in eine EIGENE Datei im Gist (lesezeit-koreader-<Gerät>.json).
  Die Hauptdatei der App (lesezeit-sync.json) wird nie verändert.
- Ändert nichts an den Markierungen in KOReader (nur Kindle → App).
- Ohne WLAN wird alles hier gemerkt und beim nächsten Mal hochgeladen.
]]
local DataStorage = require("datastorage")
local Device = require("device")
local InfoMessage = require("ui/widget/infomessage")
local InputDialog = require("ui/widget/inputdialog")
local LuaSettings = require("luasettings")
local NetworkMgr = require("ui/network/manager")
local UIManager = require("ui/uimanager")
local WidgetContainer = require("ui/widget/container/widgetcontainer")
local http = require("socket.http")
local lfs = require("libs/libkoreader-lfs")
local logger = require("logger")
local ltn12 = require("ltn12")
local rapidjson = require("rapidjson")
local socket = require("socket")
local socketutil = require("socketutil")

local API = "https://api.github.com"
local MAIN_FILE = "lesezeit-sync.json"

local Lesezeit = WidgetContainer:extend{
    name = "lesezeit",
    is_doc_only = false,
}

local store   -- gemeinsam für Dateiübersicht und Buchansicht

function Lesezeit:init()
    if not store then
        store = LuaSettings:open(DataStorage:getSettingsDir() .. "/lesezeit.lua")
    end
    self.last_turn = nil
    self.last_page = nil
    self:importTokenFile()
    self.ui.menu:registerToMainMenu(self)
end

-- Schlüssel aus token.txt im Plugin-Ordner übernehmen (dann muss man ihn
-- nicht auf dem Kindle tippen). Die Datei wird danach gelöscht.
function Lesezeit:importTokenFile()
    local path = self.path and (self.path .. "/token.txt")
    local f = path and io.open(path, "r")
    if not f then return end
    local token = (f:read("*a") or ""):match("[%w_]+_[%w_]+")
    f:close()
    if token then
        self:setToken(token)
        os.remove(path)
    end
end

function Lesezeit:setToken(token)
    store:saveSetting("token", token ~= "" and token or nil)
    store:delSetting("gist_id")
    store:flush()
end

local function info(text, timeout)
    UIManager:show(InfoMessage:new{ text = text, timeout = timeout })
end

-- ---- Menü ----
function Lesezeit:addToMainMenu(menu_items)
    menu_items.lesezeit = {
        text = "Lesezeit",
        sorting_hint = "tools",
        sub_item_table = {
            {
                text = "Jetzt übertragen",
                callback = function() self:syncNow() end,
            },
            {
                text = "Beim Schließen automatisch übertragen",
                checked_func = function() return store:nilOrTrue("auto") end,
                callback = function()
                    store:saveSetting("auto", not store:nilOrTrue("auto"))
                    store:flush()
                end,
                separator = true,
            },
            {
                text_func = function()
                    return store:readSetting("token") and "GitHub-Schlüssel ändern" or "GitHub-Schlüssel eingeben"
                end,
                keep_menu_open = true,
                callback = function() self:askToken() end,
            },
            {
                text = "Status",
                keep_menu_open = true,
                callback = function() self:showStatus() end,
            },
        },
    }
end

function Lesezeit:askToken()
    local dialog
    dialog = InputDialog:new{
        title = "GitHub-Schlüssel (beginnt mit ghp_)",
        input = "",
        buttons = {{
            { text = "Abbrechen", id = "close", callback = function() UIManager:close(dialog) end },
            { text = "Speichern", is_enter_default = true, callback = function()
                local token = dialog:getInputText():gsub("%s", "")
                UIManager:close(dialog)
                if token ~= "" then
                    self:setToken(token)
                    info("Schlüssel gespeichert.", 2)
                end
            end },
        }},
    }
    UIManager:show(dialog)
    dialog:onShowKeyboard()
end

function Lesezeit:showStatus()
    local last = store:readSetting("last_sync")
    local lines = {
        store:readSetting("token") and "Schlüssel: vorhanden" or "Schlüssel: fehlt",
        "Zuletzt übertragen: " .. (last and os.date("%d.%m.%Y %H:%M", last) or "noch nie"),
        store:isTrue("pending") and "Es warten Änderungen auf WLAN." or "Nichts offen.",
    }
    local err = store:readSetting("last_error")
    if err then table.insert(lines, "Letzter Fehler: " .. err) end
    info(table.concat(lines, "\n"))
end

-- ---- Daten aus dem offenen Buch sammeln ----
-- KOReader schreibt Zeiten als "2026-12-24 18:30:00" (Ortszeit) → Millisekunden
local function toMillis(s)
    if type(s) ~= "string" then return nil end
    local y, mo, d, h, mi, sec = s:match("(%d+)-(%d+)-(%d+) (%d+):(%d+):(%d+)")
    if not y then return nil end
    return os.time{ year = tonumber(y), month = tonumber(mo), day = tonumber(d),
                    hour = tonumber(h), min = tonumber(mi), sec = tonumber(sec) } * 1000
end

function Lesezeit:bookKey()
    local path = self.ui.document.file
    local attr = lfs.attributes(path)
    if not attr then return nil end
    local stamp = attr.size .. "-" .. attr.modification
    local keys = store:readSetting("keys", {})
    if not (keys[path] and keys[path].stamp == stamp) then
        local key = require("lesezeit_fingerprint")(path)
        if not key then return nil end
        keys[path] = { stamp = stamp, key = key }
    end
    return keys[path].key
end

-- Merkt den Stand des offenen Buchs. true = es gibt etwas hochzuladen.
function Lesezeit:snapshot()
    local ui = self.ui
    if not (ui.document and ui.rolling and ui.annotation) then return false end
    if not ui.document.file:lower():match("%.epub$") then return false end
    local key = self:bookKey()
    if not key then return false end

    local highlights = {}
    for _, a in ipairs(ui.annotation.annotations or {}) do
        if a.drawer and type(a.pos0) == "string" and type(a.pos1) == "string" and a.datetime then
            table.insert(highlights, {
                datetime = a.datetime,
                created = toMillis(a.datetime),
                updated = toMillis(a.datetime_updated or a.datetime),
                pos0 = a.pos0,
                pos1 = a.pos1,
                text = a.text or "",
                note = a.note,
                chapter = a.chapter,
                color = a.color,
            })
        end
    end

    local books = store:readSetting("books", {})
    local old = books[key]
    -- Lesestand nur melden, wenn wirklich geblättert wurde
    local progress = old and old.progress
    if self.last_turn then
        progress = {
            pos = ui.rolling:getLastProgress(),
            percent = ui.rolling:getLastPercent(),
            updated = self.last_turn * 1000,
        }
    end
    if #highlights == 0 and not progress and not old then return false end

    local props = ui.doc_props or {}
    local book = {
        title = props.display_title or props.title or "",
        author = props.authors or "",
        progress = progress,
        highlights = rapidjson.array(highlights),
    }
    -- unverändert → nichts zu tun
    local fp = rapidjson.encode(book, { sort_keys = true })
    local sums = store:readSetting("sums", {})
    if sums[key] == fp then return store:isTrue("pending") end
    sums[key] = fp
    books[key] = book
    store:saveSetting("pending", true)
    store:flush()
    return true
end

-- ---- Lesezeit aus der KOReader-Statistik ----
-- KOReader führt je Seite Buch, Startzeit und Dauer. Daraus werden Summen je Tag
-- und Buch sowie zusammenhängende Zeiträume (höchstens ein Jahr zurück).
-- Nur lesen: An der Statistik von KOReader wird nichts verändert.
local SESSION_GAP = 3 * 60
local SESSION_DAYS = 366

local function readStats()
    local path = DataStorage:getSettingsDir() .. "/statistics.sqlite3"
    if lfs.attributes(path, "mode") ~= "file" then return nil end
    local conn = require("lua-ljsqlite3/init").open(path)
    local ok, stats = pcall(function()
        local days, books, sessions = {}, {}, {}
        local r = conn:exec([[
            SELECT strftime('%Y-%m-%d', start_time, 'unixepoch', 'localtime') AS day, sum(duration)
            FROM page_stat_data GROUP BY day ORDER BY day;]])
        for i = 1, r and #r[1] or 0 do days[i] = { r[1][i], tonumber(r[2][i]) } end
        r = conn:exec([[
            SELECT book.id, book.title, sum(p.duration)
            FROM page_stat_data p JOIN book ON book.id = p.id_book GROUP BY book.id ORDER BY book.id;]])
        for i = 1, r and #r[1] or 0 do
            books[i] = { tostring(tonumber(r[1][i])), r[2][i] or "", tonumber(r[3][i]) }
        end
        r = conn:exec(string.format([[
            SELECT id_book, start_time, duration FROM page_stat_data
            WHERE start_time > %d AND duration > 0 ORDER BY start_time;]], os.time() - SESSION_DAYS * 86400))
        for i = 1, r and #r[1] or 0 do
            local id, from = tostring(tonumber(r[1][i])), tonumber(r[2][i])
            local to = from + tonumber(r[3][i])
            local last = sessions[#sessions]
            if last and last[1] == id and from - last[3] < SESSION_GAP then
                last[3] = math.max(last[3], to)
            else
                table.insert(sessions, { id, from, to })
            end
        end
        return { days = days, books = books, sessions = sessions }
    end)
    conn:close()
    if not ok then logger.warn("Lesezeit: Statistik", stats) return nil end
    return stats
end

-- true = neue Lesezeit zum Hochladen
function Lesezeit:snapshotStats()
    -- Zeit der laufenden Sitzung erst von KOReader speichern lassen
    -- (die gerade offene Seite kommt beim nächsten Mal dazu)
    local plugin = self.ui.statistics
    if self.ui.document and plugin and plugin.insertDB then pcall(plugin.insertDB, plugin) end
    local ok, stats = pcall(readStats)
    if not ok or not stats or #stats.days == 0 then return false end
    local fp = rapidjson.encode(stats)
    if store:readSetting("stats_sum") == fp then return false end
    store:saveSetting("stats_sum", fp)
    store:saveSetting("stats", stats)
    store:saveSetting("pending", true)
    store:flush()
    return true
end

-- ---- GitHub ----
local function request(method, path, body)
    local payload = body and rapidjson.encode(body)
    local sink = {}
    socketutil:set_timeout(socketutil.LARGE_BLOCK_TIMEOUT, socketutil.LARGE_TOTAL_TIMEOUT)
    local ok, code = pcall(function()
        return (socket.skip(1, http.request{
            url = API .. path,
            method = method,
            headers = {
                ["Accept"] = "application/vnd.github+json",
                ["Authorization"] = "Bearer " .. store:readSetting("token"),
                ["User-Agent"] = "Lesezeit-KOReader",
                ["Content-Type"] = payload and "application/json" or nil,
                ["Content-Length"] = payload and tostring(#payload) or nil,
            },
            source = payload and ltn12.source.string(payload) or nil,
            sink = ltn12.sink.table(sink),
        }))
    end)
    socketutil:reset_timeout()
    if not ok or type(code) ~= "number" then return nil, "Keine Verbindung zu GitHub." end
    if code == 401 then return nil, "Der GitHub-Schlüssel ist ungültig oder abgelaufen.", code end
    if code == 403 then return nil, "GitHub verweigert den Zugriff (Häkchen bei „gist“ gesetzt?).", code end
    if code == 404 then return nil, "Speicher bei GitHub nicht gefunden.", code end
    if code < 200 or code > 299 then return nil, "GitHub meldet Fehler " .. code .. ".", code end
    local data = rapidjson.decode(table.concat(sink))
    if type(data) ~= "table" then return nil, "Unerwartete Antwort von GitHub." end
    return data
end

local function findGist()
    local id = store:readSetting("gist_id")
    if id then return id end
    for page = 1, 10 do
        local list, err = request("GET", "/gists?per_page=100&page=" .. page)
        if not list then return nil, err end
        for _, g in ipairs(list) do
            if g.files and g.files[MAIN_FILE] then
                store:saveSetting("gist_id", g.id)
                return g.id
            end
        end
        if #list < 100 then break end
    end
    return nil, "Noch kein Lesezeit-Speicher gefunden. Bitte zuerst in der App „Geräte abgleichen“ einrichten (mit demselben GitHub-Konto)."
end

function Lesezeit:upload()
    if not store:readSetting("token") then return false, "Es fehlt noch der GitHub-Schlüssel." end
    local device_id = (G_reader_settings:readSetting("device_id") or "koreader"):gsub("[^%w]", "")
    local content = rapidjson.encode({
        version = 1,
        deviceId = device_id,
        device = Device.model and ("KOReader (" .. Device.model .. ")") or "KOReader",
        updatedAt = os.time() * 1000,
        books = store:readSetting("books", {}),
        stats = store:readSetting("stats"),
    })
    local body = { files = { ["lesezeit-koreader-" .. device_id .. ".json"] = { content = content } } }
    local id, err, code, res
    for _ = 1, 2 do
        id, err = findGist()
        if not id then break end
        res, err, code = request("PATCH", "/gists/" .. id, body)
        if res or code ~= 404 then break end
        store:delSetting("gist_id")   -- Speicher wurde neu angelegt → neu suchen
    end
    if res then
        store:saveSetting("pending", false)
        store:saveSetting("last_sync", os.time())
        store:delSetting("last_error")
    else
        store:saveSetting("last_error", err)
        logger.warn("Lesezeit:", err)
    end
    store:flush()
    return res ~= nil, err
end

function Lesezeit:syncNow()
    if not store:readSetting("token") then return self:askToken() end
    self:snapshot()
    self:snapshotStats()
    if NetworkMgr:willRerunWhenOnline(function() self:syncNow() end) then return end
    local wait = InfoMessage:new{ text = "Übertrage an Lesezeit …" }
    UIManager:show(wait)
    UIManager:forceRePaint()
    local ok, err = self:upload()
    UIManager:close(wait)
    info(ok and "Fertig. In der App erscheint alles beim nächsten Abgleich." or err, ok and 3 or nil)
end

-- Still im Hintergrund: nur wenn WLAN schon an ist, nie mit Meldung
function Lesezeit:autoSync()
    if not store:nilOrTrue("auto") then return end
    local ok, err = pcall(self.snapshot, self)
    if not ok then logger.warn("Lesezeit:", err) end
    self:snapshotStats()
    if store:isTrue("pending") and store:readSetting("token") and NetworkMgr:isOnline() then self:upload() end
end

-- ---- Ereignisse von KOReader ----
function Lesezeit:onPageUpdate(page)
    if self.last_page and page ~= self.last_page then self.last_turn = os.time() end
    self.last_page = page
end

function Lesezeit:onCloseDocument() self:autoSync() end
function Lesezeit:onSuspend() self:autoSync() end

function Lesezeit:onNetworkConnected()
    if store:isTrue("pending") and store:nilOrTrue("auto") and store:readSetting("token") then
        UIManager:scheduleIn(2, function()
            if store:isTrue("pending") and NetworkMgr:isOnline() then self:upload() end
        end)
    end
end

return Lesezeit
