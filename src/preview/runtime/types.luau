-- Roblox value types for the preview. Vector3 is Luau's native vector, as it is in Roblox; the rest are tables
-- with metatables, and the script environment's typeof() reports their Roblox names.
local host = __host
local rt = { T = {} }
__rt = rt
local T = rt.T

local function fmt(n)
	if n ~= n then return "nan" end
	if n == math.huge then return "inf" elseif n == -math.huge then return "-inf" end
	if n == math.floor(n) and math.abs(n) < 1e15 then return string.format("%d", n) end
	return (string.format("%.9g", n))
end
rt.fmt = fmt
local function typeOf(v)
	if type(v) == "table" then
		local mt = getmetatable(v)
		if type(mt) == "table" and rawget(mt, "__type") then return rawget(mt, "__type") end
	end
	return typeof(v)
end
rt.typeof = typeOf

local function argError(i, want, v, fn)
	error(string.format("invalid argument #%d to '%s' (%s expected, got %s)", i, fn or "?", want, typeOf(v)), 3)
end
local function num(v, i, fn, default)
	if v == nil and default ~= nil then return default end
	if type(v) == "number" then return v end
	local n = tonumber(v)
	if n and type(v) == "string" then return n end
	argError(i, "number", v, fn)
end

-- A value type: fields listed in `fields` are read-only members, `methods` are shared.
local function valueType(name, methods, meta)
	local mt = meta or {}
	mt.__type = name
	mt.__metatable = "The metatable is locked"
	local getters = mt.getters or {}
	mt.getters = nil
	mt.__index = function(self, k)
		local g = getters[k]
		if g then return g(self) end
		local m = methods[k]
		if m then return m end
		error(tostring(k) .. " is not a valid member of " .. name, 2)
	end
	mt.__newindex = function(_, k)
		error(tostring(k) .. " cannot be assigned to", 2)
	end
	return mt
end
-- getmetatable() is locked for scripts, so this file keeps its own way to see types.
local META = {}
local rawmeta = setmetatable
typeOf = function(v)
	if type(v) == "table" then
		local t = rawget(v, "__t")
		if t and META[t] then return t end
	end
	return typeof(v)
end
rt.typeof = typeOf
local function define(name, methods, meta)
	local mt = valueType(name, methods, meta)
	META[name] = mt
	return function(fields)
		fields.__t = name
		return rawmeta(fields, mt)
	end
end
local function is(v, name) return type(v) == "table" and rawget(v, "__t") == name end
rt.is = is

-- ------------------------------------------------------------------ Vector3
local V3 = {}
local vec = vector.create
T.Vector3 = {
	new = function(x, y, z) return vec(num(x, 1, "new", 0), num(y, 2, "new", 0), num(z, 3, "new", 0)) end,
	zero = vec(0, 0, 0), one = vec(1, 1, 1), xAxis = vec(1, 0, 0), yAxis = vec(0, 1, 0), zAxis = vec(0, 0, 1),
	fromNormalId = function(n) return rt.normalVector(n) end,
	FromNormalId = function(n) return rt.normalVector(n) end,
	FromAxis = function(a) return a.Name == "X" and vec(1, 0, 0) or a.Name == "Y" and vec(0, 1, 0) or vec(0, 0, 1) end,
}
local function mag(v) return math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) end
function V3.Dot(a, b) return a.x * b.x + a.y * b.y + a.z * b.z end
function V3.Cross(a, b) return vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x) end
function V3.Lerp(a, b, t) return a + (b - a) * t end
function V3.FuzzyEq(a, b, e) return mag(a - b) <= (e or 1e-5) * math.max(1, mag(a)) end
function V3.Abs(a) return vec(math.abs(a.x), math.abs(a.y), math.abs(a.z)) end
function V3.Floor(a) return vec(math.floor(a.x), math.floor(a.y), math.floor(a.z)) end
function V3.Ceil(a) return vec(math.ceil(a.x), math.ceil(a.y), math.ceil(a.z)) end
function V3.Sign(a) return vec(math.sign(a.x), math.sign(a.y), math.sign(a.z)) end
function V3.Max(a, b) return vec(math.max(a.x, b.x), math.max(a.y, b.y), math.max(a.z, b.z)) end
function V3.Min(a, b) return vec(math.min(a.x, b.x), math.min(a.y, b.y), math.min(a.z, b.z)) end
function V3.Angle(a, b, axis)
	local ang = math.atan2(mag(V3.Cross(a, b)), V3.Dot(a, b))
	if axis and V3.Dot(V3.Cross(a, b), axis) < 0 then return -ang end
	return ang
end
host.setvectormeta({
	__type = "Vector3",
	__index = function(v, k)
		if k == "Magnitude" then return mag(v) end
		if k == "Unit" then return v / mag(v) end
		local m = V3[k]
		if m then return m end
		error(tostring(k) .. " is not a valid member of Vector3", 2)
	end,
	__tostring = function(v) return fmt(v.x) .. ", " .. fmt(v.y) .. ", " .. fmt(v.z) end,
	__metatable = "The metatable is locked",
})

-- ------------------------------------------------------------------ Vector2
local V2 = {}
local newV2
newV2 = define("Vector2", V2, {
	getters = {
		Magnitude = function(v) return math.sqrt(v.X * v.X + v.Y * v.Y) end,
		Unit = function(v) local m = math.sqrt(v.X * v.X + v.Y * v.Y) return newV2({ X = v.X / m, Y = v.Y / m }) end,
		x = function(v) return v.X end, y = function(v) return v.Y end,
	},
	__add = function(a, b) return newV2({ X = a.X + b.X, Y = a.Y + b.Y }) end,
	__sub = function(a, b) return newV2({ X = a.X - b.X, Y = a.Y - b.Y }) end,
	__mul = function(a, b)
		if type(a) == "number" then return newV2({ X = a * b.X, Y = a * b.Y }) end
		if type(b) == "number" then return newV2({ X = a.X * b, Y = a.Y * b }) end
		return newV2({ X = a.X * b.X, Y = a.Y * b.Y })
	end,
	__div = function(a, b)
		if type(b) == "number" then return newV2({ X = a.X / b, Y = a.Y / b }) end
		return newV2({ X = a.X / b.X, Y = a.Y / b.Y })
	end,
	__unm = function(a) return newV2({ X = -a.X, Y = -a.Y }) end,
	__eq = function(a, b) return a.X == b.X and a.Y == b.Y end,
	__tostring = function(v) return fmt(v.X) .. ", " .. fmt(v.Y) end,
})
T.Vector2 = { new = function(x, y) return newV2({ X = num(x, 1, "new", 0), Y = num(y, 2, "new", 0) }) end }
T.Vector2.zero, T.Vector2.one = T.Vector2.new(0, 0), T.Vector2.new(1, 1)
T.Vector2.xAxis, T.Vector2.yAxis = T.Vector2.new(1, 0), T.Vector2.new(0, 1)
function V2.Dot(a, b) return a.X * b.X + a.Y * b.Y end
function V2.Cross(a, b) return a.X * b.Y - a.Y * b.X end
function V2.Lerp(a, b, t) return a + (b - a) * t end
function V2.Abs(a) return T.Vector2.new(math.abs(a.X), math.abs(a.Y)) end
function V2.Floor(a) return T.Vector2.new(math.floor(a.X), math.floor(a.Y)) end
function V2.Max(a, b) return T.Vector2.new(math.max(a.X, b.X), math.max(a.Y, b.Y)) end
function V2.Min(a, b) return T.Vector2.new(math.min(a.X, b.X), math.min(a.Y, b.Y)) end

-- ------------------------------------------------------------------ CFrame: { p = Vector3, r = right, u = up, b = back } columns
local CF = {}
local newCF
local function cf(p, r, u, b) return newCF({ p = p, r = r, u = u, b = b }) end
local X, Y, Z, ZERO = vec(1, 0, 0), vec(0, 1, 0), vec(0, 0, 1), vec(0, 0, 0)
local function rotate(c, v) return c.r * v.x + c.u * v.y + c.b * v.z end
local dot = V3.Dot
local function unrotate(c, v) return vec(dot(c.r, v), dot(c.u, v), dot(c.b, v)) end
newCF = define("CFrame", CF, {
	getters = {
		Position = function(c) return c.p end,
		X = function(c) return c.p.x end, Y = function(c) return c.p.y end, Z = function(c) return c.p.z end,
		x = function(c) return c.p.x end, y = function(c) return c.p.y end, z = function(c) return c.p.z end,
		Rotation = function(c) return cf(ZERO, c.r, c.u, c.b) end,
		LookVector = function(c) return -c.b end, RightVector = function(c) return c.r end, UpVector = function(c) return c.u end,
		XVector = function(c) return c.r end, YVector = function(c) return c.u end, ZVector = function(c) return c.b end,
		lookVector = function(c) return -c.b end, rightVector = function(c) return c.r end, upVector = function(c) return c.u end,
	},
	__mul = function(a, b)
		if not is(a, "CFrame") then error("attempt to perform arithmetic (mul) on " .. typeOf(a) .. " and CFrame", 2) end
		if typeOf(b) == "Vector3" then return a.p + rotate(a, b) end
		if not is(b, "CFrame") then error("invalid argument #2 to CFrame multiply (CFrame or Vector3 expected, got " .. typeOf(b) .. ")", 2) end
		return cf(a.p + rotate(a, b.p), rotate(a, b.r), rotate(a, b.u), rotate(a, b.b))
	end,
	__add = function(a, v) return cf(a.p + v, a.r, a.u, a.b) end,
	__sub = function(a, v) return cf(a.p - v, a.r, a.u, a.b) end,
	__eq = function(a, b) return a.p == b.p and a.r == b.r and a.u == b.u and a.b == b.b end,
	__tostring = function(c)
		local o = {}
		for i, n in { CF.GetComponents(c) } do o[i] = fmt(n) end
		return table.concat(o, ", ")
	end,
})
function CF.GetComponents(c)
	return c.p.x, c.p.y, c.p.z, c.r.x, c.u.x, c.b.x, c.r.y, c.u.y, c.b.y, c.r.z, c.u.z, c.b.z
end
CF.components = CF.GetComponents
function CF.Inverse(c)
	local r, u, b = vec(c.r.x, c.u.x, c.b.x), vec(c.r.y, c.u.y, c.b.y), vec(c.r.z, c.u.z, c.b.z)
	local i = cf(ZERO, r, u, b)
	return cf(-rotate(i, c.p), r, u, b)
end
CF.inverse = CF.Inverse
function CF.ToWorldSpace(a, b) return a * b end
function CF.ToObjectSpace(a, b) return CF.Inverse(a) * b end
function CF.PointToWorldSpace(a, v) return a.p + rotate(a, v) end
function CF.PointToObjectSpace(a, v) return unrotate(a, v - a.p) end
function CF.VectorToWorldSpace(a, v) return rotate(a, v) end
function CF.VectorToObjectSpace(a, v) return unrotate(a, v) end
local function unit(v, fallback) local m = mag(v) if m < 1e-9 then return fallback end return v / m end
function CF.Orthonormalize(c)
	local r = unit(c.r, X)
	local u = unit(c.u - r * dot(r, c.u), Y)
	return cf(c.p, r, u, V3.Cross(r, u))
end
local function axisAngle(axis, t)
	local a, s, co = unit(axis, X), math.sin(t), math.cos(t)
	local k = 1 - co
	return cf(ZERO,
		vec(a.x * a.x * k + co, a.x * a.y * k + a.z * s, a.x * a.z * k - a.y * s),
		vec(a.x * a.y * k - a.z * s, a.y * a.y * k + co, a.y * a.z * k + a.x * s),
		vec(a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, a.z * a.z * k + co))
end
function CF.ToAxisAngle(c)
	local tr = c.r.x + c.u.y + c.b.z
	local ang = math.acos(math.clamp((tr - 1) / 2, -1, 1))
	if ang < 1e-6 then return X, 0 end
	local ax = vec(c.u.z - c.b.y, c.b.x - c.r.z, c.r.y - c.u.x)
	if mag(ax) < 1e-6 then
		ax = vec(math.sqrt(math.max(0, (c.r.x + 1) / 2)), math.sqrt(math.max(0, (c.u.y + 1) / 2)), math.sqrt(math.max(0, (c.b.z + 1) / 2)))
		if c.r.y < 0 then ax = vec(ax.x, -ax.y, ax.z) end
		if c.r.z < 0 then ax = vec(ax.x, ax.y, -ax.z) end
	end
	return unit(ax, X), ang
end
function CF.Lerp(a, b, t)
	local axis, ang = CF.ToAxisAngle(CF.ToObjectSpace(a, b))
	local r = cf(ZERO, a.r, a.u, a.b) * axisAngle(axis, ang * t)
	return cf(a.p + (b.p - a.p) * t, r.r, r.u, r.b)
end
function CF.ToEulerAnglesXYZ(c) return math.atan2(-c.b.y, c.b.z), math.asin(math.clamp(c.b.x, -1, 1)), math.atan2(-c.u.x, c.r.x) end
function CF.ToEulerAnglesYXZ(c) return math.asin(math.clamp(-c.b.y, -1, 1)), math.atan2(c.b.x, c.b.z), math.atan2(c.r.y, c.u.y) end
CF.ToOrientation = CF.ToEulerAnglesYXZ
CF.toEulerAnglesXYZ = CF.ToEulerAnglesXYZ
function CF.ToEulerAngles(c, order) if order and order.Name == "YXZ" then return CF.ToEulerAnglesYXZ(c) end return CF.ToEulerAnglesXYZ(c) end
function CF.FuzzyEq(a, b, e)
	return V3.FuzzyEq(a.p, b.p, e) and V3.FuzzyEq(a.r, b.r, e) and V3.FuzzyEq(a.u, b.u, e) and V3.FuzzyEq(a.b, b.b, e)
end
function CF.AngleBetween(a, b) local _, t = CF.ToAxisAngle(CF.ToObjectSpace(a, b)) return t end

local C = {}
T.CFrame = C
local function look(at, target, up)
	local back = unit(at - target, Z)
	local right = V3.Cross(up or Y, back)
	if mag(right) < 1e-6 then right = V3.Cross(back.y > 0 and -Z or Z, back) end
	right = unit(right, X)
	return cf(at, right, V3.Cross(back, right), back)
end
function C.new(...)
	local n = select("#", ...)
	if n == 0 then return cf(ZERO, X, Y, Z) end
	local a, b, c = ...
	if typeOf(a) == "Vector3" then
		if n == 1 or b == nil then return cf(a, X, Y, Z) end
		if typeOf(b) ~= "Vector3" then argError(2, "Vector3", b, "new") end
		return look(a, b)
	end
	local p = vec(num(a, 1, "new"), num(b, 2, "new"), num(c, 3, "new"))
	if n == 3 then return cf(p, X, Y, Z) end
	if n == 7 then
		local _, _, _, x, y, z, w = ...
		local l = math.sqrt(x * x + y * y + z * z + w * w)
		x, y, z, w = x / l, y / l, z / l, w / l
		return cf(p, vec(1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)), vec(2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)), vec(2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)))
	end
	if n == 12 then
		local m = { ... }
		return cf(p, vec(m[4], m[7], m[10]), vec(m[5], m[8], m[11]), vec(m[6], m[9], m[12]))
	end
	error("Invalid number of arguments: " .. n, 2)
end
C.identity = cf(ZERO, X, Y, Z)
function C.lookAt(a, b, up) return look(a, b, up) end
function C.lookAlong(a, d, up) return look(a, a + d, up) end
function C.fromAxisAngle(v, r) return axisAngle(v, r) end
C.FromAxisAngle = C.fromAxisAngle
function C.Angles(x, y, z) return axisAngle(X, num(x, 1, "Angles")) * axisAngle(Y, num(y, 2, "Angles")) * axisAngle(Z, num(z, 3, "Angles")) end
C.fromEulerAnglesXYZ = C.Angles
function C.fromEulerAnglesYXZ(x, y, z) return axisAngle(Y, y) * axisAngle(X, x) * axisAngle(Z, z) end
C.fromOrientation = C.fromEulerAnglesYXZ
function C.fromEulerAngles(x, y, z, order) if order and order.Name == "YXZ" then return C.fromEulerAnglesYXZ(x, y, z) end return C.Angles(x, y, z) end
function C.fromMatrix(p, x, y, z) return cf(p, x, y, z or V3.Cross(x, y)) end
function C.fromRotationBetweenVectors(a, b)
	local c = V3.Cross(a, b)
	return mag(c) < 1e-6 and (dot(a, b) > 0 and C.identity or axisAngle(math.abs(unit(a, X).x) < 0.9 and V3.Cross(a, X) or V3.Cross(a, Y), math.pi)) or axisAngle(c, V3.Angle(a, b))
end

-- ------------------------------------------------------------------ Color3 and BrickColor
local C3 = {}
local newC3 = define("Color3", C3, {
	getters = { r = function(c) return c.R end, g = function(c) return c.G end, b = function(c) return c.B end },
	__eq = function(a, b) return a.R == b.R and a.G == b.G and a.B == b.B end,
	__tostring = function(c) return fmt(c.R) .. ", " .. fmt(c.G) .. ", " .. fmt(c.B) end,
})
local Color3 = {}
T.Color3 = Color3
function Color3.new(r, g, b) return newC3({ R = num(r, 1, "new", 0), G = num(g, 2, "new", 0), B = num(b, 3, "new", 0) }) end
function Color3.fromRGB(r, g, b) return newC3({ R = num(r, 1, "fromRGB", 0) / 255, G = num(g, 2, "fromRGB", 0) / 255, B = num(b, 3, "fromRGB", 0) / 255 }) end
function Color3.fromHSV(h, s, v)
	local i = math.floor(h * 6)
	local f = h * 6 - i
	local p, q, t = v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)
	i = i % 6
	if i == 0 then return Color3.new(v, t, p) elseif i == 1 then return Color3.new(q, v, p) elseif i == 2 then return Color3.new(p, v, t)
	elseif i == 3 then return Color3.new(p, q, v) elseif i == 4 then return Color3.new(t, p, v) end
	return Color3.new(v, p, q)
end
function Color3.fromHex(h)
	local s = string.gsub(h, "#", "")
	if #s == 3 then s = string.gsub(s, ".", "%0%0") end
	local n = #s == 6 and tonumber(s, 16)
	if not n then error("Unable to convert characters to hex value", 2) end
	return Color3.fromRGB(bit32.rshift(n, 16), bit32.band(bit32.rshift(n, 8), 255), bit32.band(n, 255))
end
function C3.ToHSV(c)
	local mx, mn = math.max(c.R, c.G, c.B), math.min(c.R, c.G, c.B)
	local d, h = mx - mn, 0
	if d > 0 then
		if mx == c.R then h = ((c.G - c.B) / d) % 6 elseif mx == c.G then h = (c.B - c.R) / d + 2 else h = (c.R - c.G) / d + 4 end
	end
	return h / 6, mx == 0 and 0 or d / mx, mx
end
Color3.toHSV = C3.ToHSV
function C3.Lerp(a, b, t) return Color3.new(a.R + (b.R - a.R) * t, a.G + (b.G - a.G) * t, a.B + (b.B - a.B) * t) end
C3.lerp = C3.Lerp
function C3.ToHex(c) return string.format("%02x%02x%02x", math.round(math.clamp(c.R, 0, 1) * 255), math.round(math.clamp(c.G, 0, 1) * 255), math.round(math.clamp(c.B, 0, 1) * 255)) end

local newBC = define("BrickColor", {}, {
	getters = { r = function(c) return c.Color.R end, g = function(c) return c.Color.G end, b = function(c) return c.Color.B end },
	__eq = function(a, b) return a.Number == b.Number end,
	__tostring = function(c) return c.Name end,
})
local bricks, byName, byNumber = {}, {}, {}
function rt.setBrickColors(list)
	for _, e in list do
		local c = newBC({ Name = e[1], Number = e[2], Color = Color3.fromRGB(e[3], e[4], e[5]) })
		table.insert(bricks, c)
		byName[e[1]] = byName[e[1]] or c
		byNumber[e[2]] = c
	end
end
local BC = {}
T.BrickColor = BC
function BC.new(a, g, b)
	if type(a) == "string" then return byName[a] or byNumber[194] end
	if g ~= nil then a = Color3.new(a, g, b) end
	if type(a) == "number" then return byNumber[a] or byNumber[194] end
	if is(a, "Color3") then
		local best, bd = nil, math.huge
		for _, c in bricks do
			local d = (c.Color.R - a.R) ^ 2 + (c.Color.G - a.G) ^ 2 + (c.Color.B - a.B) ^ 2
			if d < bd then best, bd = c, d end
		end
		return best
	end
	return byNumber[194]
end
function BC.random() return bricks[math.random(#bricks)] end
BC.Random = BC.random
for n, name in { White = "White", Gray = "Medium stone grey", DarkGray = "Dark stone grey", Black = "Black", Red = "Bright red", Yellow = "Bright yellow", Green = "Dark green", Blue = "Bright blue" } do
	BC[n] = function() return byName[name] end
end

-- ------------------------------------------------------------------ UDim, UDim2, Rect, ranges, sequences and small types
local newUDim
newUDim = define("UDim", {}, {
	__add = function(a, b) return newUDim({ Scale = a.Scale + b.Scale, Offset = a.Offset + b.Offset }) end,
	__sub = function(a, b) return newUDim({ Scale = a.Scale - b.Scale, Offset = a.Offset - b.Offset }) end,
	__unm = function(a) return newUDim({ Scale = -a.Scale, Offset = -a.Offset }) end,
	__eq = function(a, b) return a.Scale == b.Scale and a.Offset == b.Offset end,
	__tostring = function(a) return fmt(a.Scale) .. ", " .. fmt(a.Offset) end,
})
T.UDim = { new = function(s, o) return newUDim({ Scale = num(s, 1, "new", 0), Offset = math.round(num(o, 2, "new", 0)) }) end }
local U2 = {}
local newU2 = define("UDim2", U2, {
	getters = { Width = function(u) return u.X end, Height = function(u) return u.Y end },
	__add = function(a, b) return T.UDim2.new(a.X + b.X, a.Y + b.Y) end,
	__sub = function(a, b) return T.UDim2.new(a.X - b.X, a.Y - b.Y) end,
	__unm = function(a) return T.UDim2.new(-a.X, -a.Y) end,
	__eq = function(a, b) return a.X == b.X and a.Y == b.Y end,
	__tostring = function(a) return "{" .. tostring(a.X) .. "}, {" .. tostring(a.Y) .. "}" end,
})
T.UDim2 = {
	new = function(a, b, c, d)
		if is(a, "UDim") then return newU2({ X = a, Y = b or T.UDim.new() }) end
		return newU2({ X = T.UDim.new(a, b), Y = T.UDim.new(c, d) })
	end,
	fromScale = function(x, y) return newU2({ X = T.UDim.new(x, 0), Y = T.UDim.new(y, 0) }) end,
	fromOffset = function(x, y) return newU2({ X = T.UDim.new(0, x), Y = T.UDim.new(0, y) }) end,
}
function U2.Lerp(a, b, t)
	return T.UDim2.new(a.X.Scale + (b.X.Scale - a.X.Scale) * t, a.X.Offset + (b.X.Offset - a.X.Offset) * t, a.Y.Scale + (b.Y.Scale - a.Y.Scale) * t, a.Y.Offset + (b.Y.Offset - a.Y.Offset) * t)
end
local newRect = define("Rect", {}, {
	getters = { Width = function(r) return r.Max.X - r.Min.X end, Height = function(r) return r.Max.Y - r.Min.Y end },
	__eq = function(a, b) return a.Min == b.Min and a.Max == b.Max end,
	__tostring = function(r) return tostring(r.Min) .. ", " .. tostring(r.Max) end,
})
T.Rect = { new = function(a, b, c, d)
	if is(a, "Vector2") then return newRect({ Min = a, Max = b }) end
	return newRect({ Min = T.Vector2.new(a, b), Max = T.Vector2.new(c, d) })
end }
local newNR = define("NumberRange", {}, {
	__eq = function(a, b) return a.Min == b.Min and a.Max == b.Max end,
	__tostring = function(r) return fmt(r.Min) .. " " .. fmt(r.Max) .. " " end,
})
T.NumberRange = { new = function(a, b)
	if b and a > b then error("NumberRange: invalid range", 2) end
	return newNR({ Min = num(a, 1, "new"), Max = num(b, 2, "new", a) })
end }
local newNSK = define("NumberSequenceKeypoint", {}, { __tostring = function(k) return fmt(k.Time) .. " " .. fmt(k.Value) .. " " .. fmt(k.Envelope) .. " " end })
T.NumberSequenceKeypoint = { new = function(t, v, e) return newNSK({ Time = t, Value = v, Envelope = e or 0 }) end }
local newNS = define("NumberSequence", {}, { __tostring = function(s) local o = "" for _, k in s.Keypoints do o ..= tostring(k) end return o end })
T.NumberSequence = { new = function(a, b)
	if type(a) == "number" then a = { T.NumberSequenceKeypoint.new(0, a), T.NumberSequenceKeypoint.new(1, b or a) } end
	if #a < 2 or a[1].Time ~= 0 or a[#a].Time ~= 1 then error("NumberSequence must start at time 0 and end at time 1", 2) end
	return newNS({ Keypoints = a })
end }
local newCSK = define("ColorSequenceKeypoint", {}, {})
T.ColorSequenceKeypoint = { new = function(t, c) return newCSK({ Time = t, Value = c }) end }
local newCS = define("ColorSequence", {}, {})
T.ColorSequence = { new = function(a, b)
	if is(a, "Color3") then a = { T.ColorSequenceKeypoint.new(0, a), T.ColorSequenceKeypoint.new(1, b or a) } end
	if #a < 2 or a[1].Time ~= 0 or a[#a].Time ~= 1 then error("ColorSequence must start at time 0 and end at time 1", 2) end
	return newCS({ Keypoints = a })
end }
local newPP = define("PhysicalProperties", {}, {})
T.PhysicalProperties = { new = function(d, f, e, fw, ew, ab)
	if type(d) ~= "number" then return newPP({ Density = 0.7, Friction = 0.3, Elasticity = 0.5, FrictionWeight = 1, ElasticityWeight = 1, AcousticAbsorption = 1 }) end
	return newPP({ Density = d, Friction = f, Elasticity = e, FrictionWeight = fw or 1, ElasticityWeight = ew or 1, AcousticAbsorption = ab or 1 })
end }
local newRay = define("Ray", {
	ClosestPoint = function(r, p) return r.Origin + r.Direction * math.max(0, dot(p - r.Origin, r.Direction) / dot(r.Direction, r.Direction)) end,
	Distance = function(r, p) return mag(p - (r.Origin + r.Direction * math.max(0, dot(p - r.Origin, r.Direction) / dot(r.Direction, r.Direction)))) end,
}, { getters = { Unit = function(r) return T.Ray.new(r.Origin, r.Direction / mag(r.Direction)) end } })
T.Ray = { new = function(o, d) return newRay({ Origin = o or ZERO, Direction = d or ZERO }) end }
local newRegion = define("Region3", {}, { getters = { CFrame = function(r) return C.new((r.a + r.z) / 2) end, Size = function(r) return r.z - r.a end } })
T.Region3 = { new = function(a, b) return newRegion({ a = a, z = b }) end }
local newFont = define("Font", {}, { getters = { Bold = function(f) return f.Weight.Value >= 600 end } })
T.Font = {
	new = function(family, weight, style) return newFont({ Family = family, Weight = weight or rt.Enum.FontWeight.Regular, Style = style or rt.Enum.FontStyle.Normal }) end,
	fromEnum = function(e) return T.Font.new("rbxasset://fonts/families/" .. e.Name .. ".json") end,
	fromName = function(n, w, s) return T.Font.new("rbxasset://fonts/families/" .. n .. ".json", w, s) end,
	fromId = function(id, w, s) return T.Font.new("rbxassetid://" .. id, w, s) end,
}
local newTI = define("TweenInfo", {}, {})
T.TweenInfo = { new = function(t, style, dir, rep, rev, delayTime)
	return newTI({ Time = t or 1, EasingStyle = style or rt.Enum.EasingStyle.Quad, EasingDirection = dir or rt.Enum.EasingDirection.Out, RepeatCount = rep or 0, Reverses = rev or false, DelayTime = delayTime or 0 })
end }
local newContent = define("Content", {}, {})
T.Content = { fromUri = function(u) return newContent({ Uri = u, SourceType = rt.Enum.ContentSourceType.Uri }) end }
T.Content.none = newContent({ Uri = nil, SourceType = nil })

-- Filter parameter objects can be written to, unlike the types above.
local function params(name, defaults, methods)
	return { new = function()
		local o = table.clone(defaults())
		o.__t = name
		return rawmeta(o, { __index = function(_, k)
			if methods and methods[k] then return methods[k] end
			error(tostring(k) .. " is not a valid member of " .. name, 2)
		end, __metatable = "The metatable is locked" })
	end }
end
local addTo = { AddToFilter = function(p, x)
	p.FilterDescendantsInstances = table.clone(p.FilterDescendantsInstances)
	if type(x) == "table" then for _, i in x do table.insert(p.FilterDescendantsInstances, i) end else table.insert(p.FilterDescendantsInstances, x) end
end }
META.RaycastParams, META.OverlapParams = true, true
T.RaycastParams = params("RaycastParams", function() return { FilterDescendantsInstances = {}, FilterType = rt.Enum.RaycastFilterType.Exclude, IgnoreWater = false, CollisionGroup = "Default", RespectCanCollide = false, BruteForceAllSlow = false } end, addTo)
T.OverlapParams = params("OverlapParams", function() return { FilterDescendantsInstances = {}, FilterType = rt.Enum.RaycastFilterType.Exclude, MaxParts = 0, CollisionGroup = "Default", RespectCanCollide = false, Tolerance = 0 } end, addTo)
rt.newRaycastResult = define("RaycastResult", {}, {})
rt.newWaypoint = define("PathWaypoint", {}, {})
T.PathWaypoint = { new = function(p, a, l) return rt.newWaypoint({ Position = p, Action = a or rt.Enum.PathWaypointAction.Walk, Label = l or "" }) end }

local R = {}
local newRandom = define("Random", R, {})
T.Random = { new = function(seed)
	return newRandom({ s = { math.floor(seed or (host.now() * 1e6)) % 4294967296 } })
end }
-- PCG32. Seeded sequences are repeatable here but are not the same numbers Roblox produces.
local function nextRandom(r)
	local s = (r.s[1] * 1103515245 + 12345) % 4294967296
	r.s[1] = s
	local x = bit32.bxor(s, bit32.rshift(s, 15))
	return (bit32.band(x * 2654435 % 4294967296, 0xFFFFFFFF)) / 4294967296
end
function R.NextNumber(r, a, b) local x = nextRandom(r) if a then return a + (b - a) * x end return x end
function R.NextInteger(r, a, b) return a + math.floor(nextRandom(r) * (b - a + 1)) end
function R.NextUnitVector(r)
	local z, t = 2 * nextRandom(r) - 1, 2 * math.pi * nextRandom(r)
	local k = math.sqrt(1 - z * z)
	return vec(k * math.cos(t), k * math.sin(t), z)
end
function R.Shuffle(r, t) for i = #t, 2, -1 do local j = R.NextInteger(r, 1, i) t[i], t[j] = t[j], t[i] end end
function R.Clone(r) return newRandom({ s = { r.s[1] } }) end

local newDT = define("DateTime", {
	ToIsoDate = function(d) return os.date("!%Y-%m-%dT%H:%M:%SZ", d.UnixTimestamp) end,
	ToUniversalTime = function(d) local t = os.date("!*t", d.UnixTimestamp) return { Year = t.year, Month = t.month, Day = t.day, Hour = t.hour, Minute = t.min, Second = t.sec, Millisecond = 0 } end,
	FormatUniversalTime = function(d) return os.date("!%Y-%m-%d %H:%M:%S", d.UnixTimestamp) end,
}, {})
T.DateTime = {
	now = function() local t = os.time() return newDT({ UnixTimestamp = t, UnixTimestampMillis = t * 1000 }) end,
	fromUnixTimestamp = function(t) return newDT({ UnixTimestamp = t, UnixTimestampMillis = t * 1000 }) end,
}

-- ------------------------------------------------------------------ Enum
local newItem = define("EnumItem", { IsA = function(i, n) return i.EnumType.__name == n end }, {
	__eq = function(a, b) return rawequal(a, b) end,
	__tostring = function(i) return "Enum." .. i.EnumType.__name .. "." .. i.Name end,
})
META.Enum, META.Enums = true, true
local enumData = {}
rt.Enum = rawmeta({ __t = "Enums" }, {
	__index = function(self, name)
		local d = enumData[name]
		if not d then error(tostring(name) .. " is not a valid member of \"Enum\"", 2) end
		local items, order, byValue = {}, {}, {}
		local e
		e = rawmeta({ __t = "Enum", __name = name, __values = byValue }, {
			__index = function(_, k)
				if k == "GetEnumItems" then return function() return table.clone(order) end end
				if k == "FromName" then return function(_, n) return items[n] end end
				if k == "FromValue" then return function(_, v) return byValue[v] end end
				local i = items[k]
				if i then return i end
				-- Key 0 is listed as None, and Roblox's own pages also call it Unknown.
				if k == "Unknown" and items.None then return items.None end
				error(tostring(k) .. " is not a valid member of \"Enum." .. name .. "\"", 2)
			end,
			__newindex = function() error("Enum items cannot be changed", 2) end,
			__tostring = function() return name end,
			__metatable = "The metatable is locked",
		})
		for n, v in d do
			local item = newItem({ Name = n, Value = v, EnumType = e })
			items[n] = item
			byValue[v] = byValue[v] or item
			table.insert(order, item)
		end
		table.sort(order, function(a, b) return a.Value < b.Value end)
		rawset(self, name, e)
		return e
	end,
	__tostring = function() return "Enums" end,
	__metatable = "The metatable is locked",
})
function rt.setEnums(d) enumData = d end
local NORMALS = { Right = X, Left = -X, Top = Y, Bottom = -Y, Back = Z, Front = -Z }
function rt.normalVector(n) return NORMALS[n.Name] end

-- ------------------------------------------------------------------ signals
local SIG = {}
local newConn = define("RBXScriptConnection", { Disconnect = function(c)
	if not c.s.on then return end
	c.s.on = false
	c.s.sig.dirty = true
end }, { getters = { Connected = function(c) return c.s.on end } })
local newSig = define("RBXScriptSignal", SIG, { __tostring = function(s) return "Signal " .. (s.name or "") end })
function rt.signal(name) return newSig({ s = { list = {} }, name = name }) end
local function connect(sig, fn, once, level)
	if type(fn) ~= "function" then error("Attempt to connect failed: Passed value is not a function", level or 3) end
	local entry = { fn = fn, on = true, once = once, sig = sig.s, owner = rt.currentScript and rt.currentScript() }
	table.insert(sig.s.list, entry)
	return newConn({ s = entry })
end
function SIG.Connect(s, fn) return connect(s, fn, false) end
SIG.connect, SIG.ConnectParallel = SIG.Connect, SIG.Connect
function SIG.Once(s, fn) return connect(s, fn, true) end
function SIG.Wait(s)
	local co = coroutine.running()
	connect(s, function(...) rt.resumeWaiting(co, ...) end, true)
	return coroutine.yield()
end
SIG.wait = SIG.Wait
function rt.fire(sig, ...)
	local s = sig.s
	local list = s.list
	if #list == 0 then return end
	for _, e in table.clone(list) do
		if e.on then
			if e.once then e.on = false s.dirty = true end
			rt.spawn(e.owner, e.fn, ...)
		end
	end
	if s.dirty then
		s.dirty = false
		local keep = {}
		for _, e in s.list do if e.on then table.insert(keep, e) end end
		s.list = keep
	end
end
function rt.hasListeners(sig) return #sig.s.list > 0 end
