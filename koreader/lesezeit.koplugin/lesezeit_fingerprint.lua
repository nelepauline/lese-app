-- Fingerabdruck einer Buchdatei. Muss exakt dasselbe Ergebnis liefern wie
-- src/services/sync/fingerprint.js in der App, sonst erkennt sie das Buch nicht.
local bit = require("bit")
local bxor, rshift, band, tobit = bit.bxor, bit.rshift, bit.band, bit.tobit

local CHUNK = 256 * 1024

-- wie Math.imul in JavaScript (32-Bit-Multiplikation)
local function imul(a, b)
    local ah, al = band(rshift(a, 16), 0xffff), band(a, 0xffff)
    local bh, bl = band(rshift(b, 16), 0xffff), band(b, 0xffff)
    return tobit(al * bl + ((ah * bl + al * bh) % 65536) * 65536)
end

local function cyrb53(parts, seed)
    local h1, h2 = bxor(tobit(0xdeadbeef), seed), bxor(0x41c6ce57, seed)
    local m1, m2 = tobit(2654435761), tobit(1597334677)
    for _, s in ipairs(parts) do
        for i = 1, #s do
            local ch = s:byte(i)
            h1 = imul(bxor(h1, ch), m1)
            h2 = imul(bxor(h2, ch), m2)
        end
    end
    local a, b = tobit(2246822507), tobit(3266489909)
    h1 = bxor(imul(bxor(h1, rshift(h1, 16)), a), imul(bxor(h2, rshift(h2, 13)), b))
    h2 = bxor(imul(bxor(h2, rshift(h2, 16)), a), imul(bxor(h1, rshift(h1, 13)), b))
    return bit.tohex(h2) .. bit.tohex(h1)
end

local function base36(n)
    local digits, out = "0123456789abcdefghijklmnopqrstuvwxyz", ""
    repeat
        local r = n % 36
        out = digits:sub(r + 1, r + 1) .. out
        n = (n - r) / 36
    until n == 0
    return out
end

return function(path)
    local f = io.open(path, "rb")
    if not f then return nil end
    local size = f:seek("end")
    f:seek("set", 0)
    local parts = { f:read(CHUNK) or "" }
    if size > CHUNK then
        f:seek("set", math.max(CHUNK, size - CHUNK))
        parts[2] = f:read(CHUNK) or ""
    end
    f:close()
    return base36(size) .. "-" .. cyrb53(parts, 1) .. cyrb53(parts, 2)
end
