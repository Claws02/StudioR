-- The instance tree: properties with Roblox's names, types and defaults, parenting, signals, attributes and tags.
local host, rt = __host, __rt
local T, is, vec = rt.T, rt.is, vector.create
local REC = setmetatable({}, { __mode = "k" }) -- userdata -> record
local BYID = {}
rt.REC, rt.BYID = REC, BYID
rt.isServer = true

local M, G, S = {}, {}, {} -- methods, getters, setters: [class][member]
rt.M, rt.G, rt.S = M, G, S
rt.METHODS = M
local function on(t, cls) t[cls] = t[cls] or {} return t[cls] end
rt.on = on

-- ------------------------------------------------------------------ wire values
local encode, decode
function encode(v, depth)
	local t = rt.typeof(v)
	if t == "nil" then return { "0" }
	elseif t == "number" then
		if v ~= v then return { "n", "nan" } elseif v == math.huge then return { "n", "inf" } elseif v == -math.huge then return { "n", "-inf" } end
		return { "n", v }
	elseif t == "string" then return { "s", v } elseif t == "boolean" then return { "b", v }
	elseif t == "Vector3" then return { "v3", v.x, v.y, v.z }
	elseif t == "CFrame" then return { "cf", v:GetComponents() }
	elseif t == "Color3" then return { "c3", v.R, v.G, v.B }
	elseif t == "Vector2" then return { "v2", v.X, v.Y }
	elseif t == "UDim" then return { "ud", v.Scale, v.Offset }
	elseif t == "UDim2" then return { "u2", v.X.Scale, v.X.Offset, v.Y.Scale, v.Y.Offset }
	elseif t == "EnumItem" then return { "e", v.EnumType.__name, v.Value }
	elseif t == "Instance" then return { "i", REC[v].id }
	elseif t == "BrickColor" then return { "bc", v.Number }
	elseif t == "NumberRange" then return { "nr", v.Min, v.Max }
	elseif t == "Rect" then return { "r", v.Min.X, v.Min.Y, v.Max.X, v.Max.Y }
	elseif t == "NumberSequence" then local o = {} for i, k in v.Keypoints do o[i] = { k.Time, k.Value, k.Envelope } end return { "ns", o }
	elseif t == "ColorSequence" then local o = {} for i, k in v.Keypoints do o[i] = { k.Time, k.Value.R, k.Value.G, k.Value.B } end return { "cs", o }
	elseif t == "Font" then return { "f", v.Family, v.Weight.Value, v.Style.Name }
	elseif t == "PhysicalProperties" then return { "pp", v.Density, v.Friction, v.Elasticity, v.FrictionWeight, v.ElasticityWeight, v.AcousticAbsorption }
	elseif t == "Content" then return { "ct", v.Uri or "" }
	elseif t == "table" then
		depth = (depth or 0) + 1
		if depth > 40 then error("tables cannot be cyclic", 0) end
		local n = #v
		if n > 0 or next(v) == nil then
			local o = {}
			for i = 1, n do o[i] = encode(v[i], depth) end
			return { "a", o }
		end
		local ks, vs = {}, {}
		for k, x in v do
			if type(k) == "string" or type(k) == "number" then table.insert(ks, k) table.insert(vs, encode(x, depth)) end
		end
		return { "d", ks, vs }
	end
	return { "0" }
end
function decode(e)
	local t = e[1]
	if t == "n" then return type(e[2]) == "number" and e[2] or (e[2] == "inf" and math.huge or e[2] == "-inf" and -math.huge or 0 / 0)
	elseif t == "s" or t == "b" then return e[2]
	elseif t == "v3" then return vec(e[2], e[3], e[4])
	elseif t == "cf" then return T.CFrame.new(table.unpack(e, 2, 13))
	elseif t == "c3" then return T.Color3.new(e[2], e[3], e[4])
	elseif t == "v2" then return T.Vector2.new(e[2], e[3])
	elseif t == "ud" then return T.UDim.new(e[2], e[3])
	elseif t == "u2" then return T.UDim2.new(e[2], e[3], e[4], e[5])
	elseif t == "e" then return rt.Enum[e[2]]:FromValue(e[3])
	elseif t == "i" then local r = BYID[e[2]] return r and r.ud
	elseif t == "bc" then return T.BrickColor.new(e[2])
	elseif t == "nr" then return T.NumberRange.new(e[2], e[3])
	elseif t == "r" then return T.Rect.new(e[2], e[3], e[4], e[5])
	elseif t == "ns" then local o = {} for i, k in e[2] do o[i] = T.NumberSequenceKeypoint.new(k[1], k[2], k[3]) end return T.NumberSequence.new(o)
	elseif t == "cs" then local o = {} for i, k in e[2] do o[i] = T.ColorSequenceKeypoint.new(k[1], T.Color3.new(k[2], k[3], k[4])) end return T.ColorSequence.new(o)
	elseif t == "f" then return T.Font.new(e[2], rt.Enum.FontWeight:FromValue(e[3]), rt.Enum.FontStyle:FromName(e[4]))
	elseif t == "pp" then return T.PhysicalProperties.new(e[2], e[3], e[4], e[5], e[6], e[7])
	elseif t == "ct" then return T.Content.fromUri(e[2])
	elseif t == "a" then local o = {} for i, x in e[2] do o[i] = decode(x) end return o
	elseif t == "d" then local o = {} for i, k in e[2] do o[k] = decode(e[3][i]) end return o
	end
	return nil
end
rt.encode, rt.decode = encode, decode

-- ------------------------------------------------------------------ classes, asked from the host once each
local INFO = {}
local function classInfo(cls)
	local i = INFO[cls]
	if i then return i end
	local d = host.sync("class", cls)
	if type(d) ~= "table" then return nil end
	i = { name = cls, chain = d.chain, props = d.props, events = {}, known = {}, defaults = {}, raw = d.defaults, creatable = d.creatable, isa = {}, m = {}, g = {}, s = {}, live = {} }
	for _, c in d.chain do i.isa[c] = true end
	for _, e in d.events do i.events[e] = true end
	for _, m in d.methods do i.known[m] = true end
	for n = #d.chain, 1, -1 do
		local c = d.chain[n]
		for k, f in M[c] or {} do i.m[k] = f end
		for k, f in G[c] or {} do i.g[k] = f end
		for k, f in S[c] or {} do i.s[k] = f end
	end
	INFO[cls] = i
	return i
end
rt.classInfo = classInfo

local function default(info, k)
	local v = info.defaults[k]
	if v == nil then
		local raw = info.raw[k]
		if raw == nil then return nil end
		v = decode(raw)
		info.defaults[k] = v
	end
	return v
end
rt.default = default

-- ------------------------------------------------------------------ change queue
local dirty, dirtyOrder = {}, {}
rt.silent = false
function rt.emit(op) if not rt.silent then host.emit(op) end end
local function mark(rec, k)
	if rt.silent or not rec.known then return end
	local d = dirty[rec]
	if not d then d = {} dirty[rec] = d table.insert(dirtyOrder, rec) end
	d[k] = true
end
rt.mark = mark
function rt.flush()
	if #dirtyOrder == 0 then return end
	local list = dirtyOrder
	dirtyOrder = {}
	for _, rec in list do
		local d = dirty[rec]
		dirty[rec] = nil
		if d and not rec.dead then
			local out = {}
			for k in d do out[k] = encode(rec.props[k]) end
			host.emit({ op = "set", id = rec.id, p = out })
		end
	end
end

-- ------------------------------------------------------------------ records
local counter = 0
local meta
local function newRecord(id, info, name)
	local ud = host.newobject(meta)
	local rec = { id = id, cls = info.name, info = info, name = name, kids = {}, props = {}, attrs = {}, tags = {}, sigs = {}, ud = ud }
	REC[ud] = rec
	return rec
end
local function freshId() counter += 1 return (rt.isServer and "s" or "c") .. counter end

local function path(rec)
	local o = rec.name
	local p = rec.parent
	while p and p.cls ~= "DataModel" do o = p.name .. "." .. o p = p.parent end
	return o
end
rt.path = path
local function get(x, i, fn)
	local r = type(x) == "userdata" and REC[x]
	if not r then error(string.format("invalid argument #%d to '%s' (Instance expected, got %s)", i or 1, fn or "?", rt.typeof(x)), 3) end
	return r
end
rt.get = get

local function signal(rec, name)
	local s = rec.sigs[name]
	if not s then s = rt.signal(name) rec.sigs[name] = s end
	return s
end
rt.signalOf = signal
local function fire(rec, name, ...) local s = rec.sigs[name] if s then rt.fire(s, ...) end end
rt.fireOn = fire

-- ------------------------------------------------------------------ properties
local WANT = { bool = "boolean", int = "number", int64 = "number", float = "number", double = "number", string = "string", Color3uint8 = "Color3", ContentId = "string", ProtectedString = "string", OptionalCFrame = "CFrame", BinaryString = "string", Ref = "Instance", SharedString = "string" }
local function check(rec, k, ptype, v)
	local en = string.match(ptype, "^token:(.+)$")
	if en then
		if is(v, "EnumItem") and v.EnumType.__name == en then return v end
		local e = rt.Enum[en]
		local i = type(v) == "string" and e:FromName(v) or type(v) == "number" and e:FromValue(v)
		if i then return i end
		error(string.format("Invalid value for enum %s", en), 4)
	end
	local want = WANT[ptype] or ptype
	local got = rt.typeof(v)
	if got == want then
		if ptype == "int" then return if v >= 0 then math.floor(v + 0.5) else math.ceil(v - 0.5) end
		if ptype == "float" then return vec(v, 0, 0).x end
		return v
	end
	if want == "Instance" and v == nil then return nil end
	if want == "PhysicalProperties" and v == nil then return nil end
	if want == "string" and got == "number" then return tostring(v) end
	if want == "number" and got == "string" and tonumber(v) then return tonumber(v) end
	if want == "Content" and got == "string" then return T.Content.fromUri(v) end
	if want == "ColorSequence" and got == "Color3" then return T.ColorSequence.new(v) end
	if want == "NumberSequence" and got == "number" then return T.NumberSequence.new(v) end
	if want == "NumberRange" and got == "number" then return T.NumberRange.new(v) end
	error(string.format("Unable to assign property %s. %s expected, got %s", k, want, got), 4)
end

local function changed(rec, k)
	local ps = rec.psigs
	if ps and ps[k] then rt.fire(ps[k]) end
	local s = rec.sigs.Changed
	if s then if rec.info.isa.ValueBase then if k == "Value" then rt.fire(s, rec.props.Value) end else rt.fire(s, k) end end
end
rt.changed = changed
-- Stores a value, queues it for the host and tells listeners. Returns false when nothing changed.
local function setRaw(rec, k, v)
	local old = rec.props[k]
	if old == nil then old = default(rec.info, k) end
	if old == v and rec.props[k] ~= nil then return false end
	rec.props[k] = v
	mark(rec, k)
	if old ~= v then changed(rec, k) return true end
	return false
end
rt.setRaw = setRaw
local function read(rec, k)
	local v = rec.props[k]
	if v ~= nil then return v end
	return default(rec.info, k)
end
rt.read = read

-- ------------------------------------------------------------------ parenting
local function eachDown(rec, fn) for _, c in table.clone(rec.kids) do fn(c) eachDown(c, fn) end end
rt.eachDown = eachDown
local function isUnder(rec, anc) local p = rec.parent while p do if p == anc then return true end p = p.parent end return false end
rt.isUnder = isUnder
rt.added, rt.removing = {}, {} -- hooks: fn(rec) when an instance enters or leaves the game tree

local function inGame(rec) local p = rec while p.parent do p = p.parent end return p.cls == "DataModel" end
rt.inGame = inGame
local function describe(rec)
	local p, a, t = {}, {}, {}
	for k, v in rec.props do p[k] = encode(v) end
	for k, v in rec.attrs do a[k] = encode(v) end
	for k in rec.tags do table.insert(t, k) end
	return { op = "new", id = rec.id, cls = rec.cls, name = rec.name, parent = rec.parent and rec.parent.id or "", p = p, a = a, t = t }
end
-- The host hears about an instance when it first joins the game tree.
local function announce(rec)
	if not rec.known then
		rec.known = true
		BYID[rec.id] = rec
		rt.emit(describe(rec))
	end
	for _, c in rec.kids do announce(c) end
end

local function setParent(rec, parent, level)
	if rec.locked then error(string.format("The Parent property of %s is locked, current parent: NULL, new parent %s", rec.name, parent and parent.name or "NULL"), level or 3) end
	local old = rec.parent
	if old == parent then return end
	if parent == rec then error("Attempt to set " .. path(rec) .. " as its own parent", level or 3) end
	if parent and isUnder(parent, rec) then error(string.format("Attempt to set parent of %s to %s would result in circular reference", path(rec), path(parent)), level or 3) end
	local was = old and inGame(old)
	local will = parent and inGame(parent)
	if was and not will then
		for _, h in rt.removing do h(rec) eachDown(rec, h) end
	end
	if old then
		local i = table.find(old.kids, rec)
		if i then table.remove(old.kids, i) end
		local a = old
		while a do if a.sigs.DescendantRemoving then rt.fire(a.sigs.DescendantRemoving, rec.ud) eachDown(rec, function(d) rt.fire(a.sigs.DescendantRemoving, d.ud) end) end a = a.parent end
	end
	rec.parent = parent
	if parent then table.insert(parent.kids, rec) end
	if will then
		if rec.known then rt.emit({ op = "parent", id = rec.id, parent = parent.id }) end
		announce(rec)
	elseif was then
		rt.emit({ op = "parent", id = rec.id, parent = "" })
	end
	if old then fire(old, "ChildRemoved", rec.ud) end
	if parent then
		fire(parent, "ChildAdded", rec.ud)
		local a = parent
		while a do if a.sigs.DescendantAdded then rt.fire(a.sigs.DescendantAdded, rec.ud) eachDown(rec, function(d) rt.fire(a.sigs.DescendantAdded, d.ud) end) end a = a.parent end
	end
	fire(rec, "AncestryChanged", rec.ud, parent and parent.ud)
	eachDown(rec, function(d) fire(d, "AncestryChanged", rec.ud, parent and parent.ud) end)
	changed(rec, "Parent")
	if will and not was then
		for _, h in rt.added do h(rec) eachDown(rec, h) end
	end
end
rt.setParent = setParent

local function destroy(rec)
	if rec.dead then return end
	fire(rec, "Destroying")
	setParent(rec, nil, 4)
	rec.locked = true
	for _, c in table.clone(rec.kids) do destroy(c) end
	rec.dead = true
	for _, s in rec.sigs do for _, e in s.s.list do e.on = false end s.s.list = {} end
	if rec.known then rt.emit({ op = "destroy", id = rec.id }) end
	BYID[rec.id] = nil
end
rt.destroy = destroy

-- ------------------------------------------------------------------ the Instance userdata
local function childNamed(rec, name) for _, c in rec.kids do if c.name == name then return c end end return nil end
rt.childNamed = childNamed
meta = {
	__type = "Instance",
	__metatable = "The metatable is locked",
	__tostring = function(ud) return REC[ud].name end,
	__index = function(ud, k)
		local rec = REC[ud]
		if k == "Name" then return rec.name elseif k == "Parent" then return rec.parent and rec.parent.ud elseif k == "ClassName" or k == "className" then return rec.cls end
		local info = rec.info
		local m = info.m[k]
		if m then return m end
		local g = info.g[k]
		if g then return g(rec) end
		local p = info.props[k]
		if p then
			local v = rec.props[k]
			if v == nil then v = default(info, k) end
			return v
		end
		if info.events[k] then
			if not rt.EVENTS[k] then rt.once("event:" .. k, info.name .. "." .. k .. " never fires in StudioR's preview. It works in Roblox.") end
			return signal(rec, k)
		end
		local c = childNamed(rec, k)
		if c then return c.ud end
		if info.known[k] then
			return function() error(string.format("%s:%s() needs the Roblox engine and is not emulated in StudioR's preview", info.name, k), 2) end
		end
		error(string.format("%s is not a valid member of %s \"%s\"", tostring(k), rec.cls, path(rec)), 2)
	end,
	__newindex = function(ud, k, v)
		local rec = REC[ud]
		if k == "Parent" then
			if v ~= nil and rt.typeof(v) ~= "Instance" then error("Unable to assign property Parent. Instance expected, got " .. rt.typeof(v), 2) end
			return setParent(rec, v and REC[v], 3)
		end
		if k == "Name" then
			v = tostring(v)
			if rec.name ~= v then rec.name = v if rec.known then rt.emit({ op = "name", id = rec.id, name = v }) end changed(rec, "Name") end
			return
		end
		local info = rec.info
		local s = info.s[k]
		if s then return s(rec, v) end
		local p = info.props[k]
		if p then
			if p[2] then error("Unable to assign property " .. k .. ". Property is read only", 2) end
			setRaw(rec, k, check(rec, k, p[1], v))
			return
		end
		if info.m[k] or info.known[k] or info.events[k] then error(k .. " cannot be assigned to", 2) end
		error(string.format("%s is not a valid member of %s \"%s\"", tostring(k), rec.cls, path(rec)), 2)
	end,
}

local function create(cls, name)
	local info = classInfo(cls)
	if not info then return nil end
	return newRecord(freshId(), info, name or cls)
end
rt.create = create
T.Instance = { new = function(cls, parent)
	if type(cls) ~= "string" then error("invalid argument #1 to 'new' (string expected, got " .. rt.typeof(cls) .. ")", 2) end
	local info = classInfo(cls)
	if not info or not info.creatable then error("Unable to create an Instance of type \"" .. cls .. "\"", 2) end
	local rec = newRecord(freshId(), info, cls)
	if parent ~= nil then setParent(rec, get(parent, 2, "new"), 3) end
	return rec.ud
end }
function rt.make(cls, name, parent, props)
	local rec = create(cls, name)
	for k, v in props or {} do rec.props[k] = v end
	if parent then setParent(rec, parent) end
	return rec
end

local function clone(rec, map)
	if read(rec, "Archivable") == false then return nil end
	local c = newRecord(freshId(), rec.info, rec.name)
	map[rec] = c
	for k, v in rec.props do c.props[k] = v end
	c.attrs, c.tags = table.clone(rec.attrs), table.clone(rec.tags)
	for _, k in rec.kids do local kc = clone(k, map) if kc then kc.parent = c table.insert(c.kids, kc) end end
	return c
end
function rt.clone(rec)
	local map = {}
	local c = clone(rec, map)
	-- References between cloned instances point at the copies, as in Roblox.
	for _, n in map do
		for k, v in n.props do
			if type(v) == "userdata" and REC[v] and map[REC[v]] then n.props[k] = map[REC[v]].ud end
		end
	end
	return c
end

-- ------------------------------------------------------------------ Instance methods
local I = on(M, "Instance")
rt.EVENTS = { Changed = true, ChildAdded = true, ChildRemoved = true, DescendantAdded = true, DescendantRemoving = true, AncestryChanged = true, AttributeChanged = true, Destroying = true }
function I.GetChildren(self) local o = {} for i, c in get(self).kids do o[i] = c.ud end return o end
I.children, I.getChildren = I.GetChildren, I.GetChildren
function I.GetDescendants(self) local o = {} eachDown(get(self), function(d) table.insert(o, d.ud) end) return o end
function I.QueryDescendants() error("Instance:QueryDescendants() is not emulated in StudioR's preview", 2) end
function I.IsA(self, c) return get(self).info.isa[c] == true end
I.isA = I.IsA
function I.FindFirstChild(self, name, deep)
	local rec = get(self)
	if type(name) ~= "string" then error("Argument 1 missing or nil", 2) end
	local c = childNamed(rec, name)
	if c then return c.ud end
	if deep then
		for _, k in rec.kids do local f = I.FindFirstChild(k.ud, name, true) if f then return f end end
	end
	return nil
end
I.findFirstChild = I.FindFirstChild
function I.FindFirstDescendant(self, name) return I.FindFirstChild(self, name, true) end
function I.FindFirstChildOfClass(self, cls) for _, c in get(self).kids do if c.cls == cls then return c.ud end end return nil end
function I.FindFirstChildWhichIsA(self, cls, deep)
	for _, c in get(self).kids do if c.info.isa[cls] then return c.ud end end
	if deep then for _, c in get(self).kids do local f = I.FindFirstChildWhichIsA(c.ud, cls, true) if f then return f end end end
	return nil
end
local function up(self, test) local p = get(self).parent while p do if test(p) then return p.ud end p = p.parent end return nil end
function I.FindFirstAncestor(self, name) return up(self, function(p) return p.name == name end) end
function I.FindFirstAncestorOfClass(self, cls) return up(self, function(p) return p.cls == cls end) end
function I.FindFirstAncestorWhichIsA(self, cls) return up(self, function(p) return p.info.isa[cls] end) end
function I.IsDescendantOf(self, a) if a == nil then return get(self).parent == nil end return isUnder(get(self), get(a, 1, "IsDescendantOf")) end
function I.IsAncestorOf(self, d) return isUnder(get(d, 1, "IsAncestorOf"), get(self)) end
function I.WaitForChild(self, name, timeout)
	local rec = get(self)
	local c = childNamed(rec, name)
	if c then return c.ud end
	local started = rt.now
	local warned = false
	while true do
		rt.wait(0)
		c = childNamed(rec, name)
		if c then return c.ud end
		if timeout and rt.now - started >= timeout then return nil end
		if not timeout and not warned and rt.now - started > 5 then
			warned = true
			rt.output("warn", string.format("Infinite yield possible on '%s:WaitForChild(\"%s\")'", path(rec), name))
		end
	end
end
function I.GetFullName(self) return path(get(self)) end
function I.Clone(self) local c = rt.clone(get(self)) return c and c.ud end
I.clone = I.Clone
function I.Destroy(self) destroy(get(self)) end
I.destroy = I.Destroy
function I.Remove(self) setParent(get(self), nil) end
I.remove = I.Remove
function I.ClearAllChildren(self) for _, c in table.clone(get(self).kids) do destroy(c) end end
function I.GetPropertyChangedSignal(self, k)
	local rec = get(self)
	if not rec.info.props[k] and k ~= "Name" and k ~= "Parent" and not rec.info.g[k] then error(k .. " is not a valid property name.", 2) end
	rec.psigs = rec.psigs or {}
	rec.psigs[k] = rec.psigs[k] or rt.signal(k)
	return rec.psigs[k]
end
function I.GetAttribute(self, k) return get(self).attrs[k] end
function I.GetAttributes(self) return table.clone(get(self).attrs) end
local ATTR = { string = true, boolean = true, number = true, UDim = true, UDim2 = true, BrickColor = true, Color3 = true, Vector2 = true, Vector3 = true, CFrame = true, NumberSequence = true, ColorSequence = true, NumberRange = true, Rect = true, Font = true, EnumItem = true }
function I.SetAttribute(self, k, v)
	local rec = get(self)
	if v ~= nil and not ATTR[rt.typeof(v)] then error(rt.typeof(v) .. " is not a supported attribute type", 2) end
	if not string.match(k, "^[%w_%-%./]+$") or #k > 100 then error("Attribute name \"" .. tostring(k) .. "\" is not valid", 2) end
	if rec.attrs[k] == v then return end
	rec.attrs[k] = v
	if rec.known then rt.emit({ op = "attr", id = rec.id, k = k, v = encode(v) }) end
	fire(rec, "AttributeChanged", k)
	if rec.asigs and rec.asigs[k] then rt.fire(rec.asigs[k]) end
end
function I.GetAttributeChangedSignal(self, k)
	local rec = get(self)
	rec.asigs = rec.asigs or {}
	rec.asigs[k] = rec.asigs[k] or rt.signal(k)
	return rec.asigs[k]
end
rt.tagHooks = {}
function I.AddTag(self, tag)
	local rec = get(self)
	if rec.tags[tag] then return end
	rec.tags[tag] = true
	if rec.known then rt.emit({ op = "tag", id = rec.id, tag = tag, on = true }) end
	for _, h in rt.tagHooks do h(rec, tag, true) end
end
function I.RemoveTag(self, tag)
	local rec = get(self)
	if not rec.tags[tag] then return end
	rec.tags[tag] = nil
	if rec.known then rt.emit({ op = "tag", id = rec.id, tag = tag, on = false }) end
	for _, h in rt.tagHooks do h(rec, tag, false) end
end
function I.HasTag(self, tag) return get(self).tags[tag] == true end
function I.GetTags(self) local o = {} for t in get(self).tags do table.insert(o, t) end return o end
function I.GetActor() return nil end
function I.GetDebugId(self) return get(self).id end

-- ------------------------------------------------------------------ ops from the host or the server
-- A reference to an instance that has not arrived yet is filled in when it does.
local missing = {}
local function later(rec, k, v)
	if v[1] ~= "i" then return end
	missing[v[2]] = missing[v[2]] or {}
	table.insert(missing[v[2]], { rec = rec, k = k })
end
function rt.apply(ops)
	for _, o in ops do
		local rec = BYID[o.id]
		if o.op == "new" and not rec then
			local info = classInfo(o.cls) or classInfo("Folder")
			rec = newRecord(o.id, info, o.name)
			rec.known = true
			BYID[o.id] = rec
			if missing[o.id] then
				for _, m in missing[o.id] do m.rec.props[m.k] = rec.ud changed(m.rec, m.k) end
				missing[o.id] = nil
			end
			for k, v in o.p do local x = decode(v) rec.props[k] = x if x == nil then later(rec, k, v) end end
			for k, v in o.a or {} do rec.attrs[k] = decode(v) end
			for _, t in o.t or {} do rec.tags[t] = true for _, h in rt.tagHooks do h(rec, t, true) end end
			local parent = BYID[o.parent]
			if parent then setParent(rec, parent) end
		elseif rec then
			if o.op == "set" then
				for k, v in o.p do
					local nv = decode(v)
					if nv == nil then later(rec, k, v) rec.props[k] = nil changed(rec, k)
					elseif rec.props[k] ~= nv then rec.props[k] = nv changed(rec, k) end
				end
			elseif o.op == "parent" then local p = BYID[o.parent] rec.locked = false setParent(rec, p)
			elseif o.op == "name" then rec.name = o.name changed(rec, "Name")
			elseif o.op == "destroy" then destroy(rec)
			elseif o.op == "attr" then
				rec.attrs[o.k] = decode(o.v)
				fire(rec, "AttributeChanged", o.k)
				if rec.asigs and rec.asigs[o.k] then rt.fire(rec.asigs[o.k]) end
			elseif o.op == "tag" then if o.on then I.AddTag(rec.ud, o.tag) else I.RemoveTag(rec.ud, o.tag) end
			end
		end
	end
end
