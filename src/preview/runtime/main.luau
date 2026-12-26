-- Starts scripts, builds the environment they see, and answers the host's calls.
local host, rt = __host, __rt
local T, REC, BYID, fire = rt.T, rt.REC, rt.BYID, rt.fireOn

-- ------------------------------------------------------------------ what scripts can see
local function show(v, depth)
	local t = rt.typeof(v)
	if t == "string" then return depth and string.format("%q", v) or v end
	if t == "number" then return tostring(v) end
	if t == "table" then
		depth = depth or 0
		if depth > 3 then return "{...}" end
		local o, n = {}, 0
		for k, x in v do
			n += 1
			if n > 40 then table.insert(o, "...") break end
			table.insert(o, type(k) == "number" and k == n and show(x, depth + 1) or "[" .. show(k, depth + 1) .. "] = " .. show(x, depth + 1))
		end
		return n == 0 and "{}" or "{ " .. table.concat(o, ", ") .. " }"
	end
	return tostring(v)
end
local function join(...) local a = table.pack(...) local o = {} for i = 1, a.n do o[i] = show(a[i]) end return table.concat(o, " ") end

local shared, G_ = {}, {}
local base = {}
for _, n in { "assert", "error", "ipairs", "next", "pairs", "pcall", "rawequal", "rawget", "rawset", "rawlen", "select", "setmetatable", "tonumber", "tostring", "unpack", "xpcall", "math", "string", "table", "coroutine", "bit32", "utf8", "os", "buffer", "vector", "newproxy", "gcinfo" } do base[n] = _G[n] end
base._VERSION = "Luau"
base.debug = { traceback = debug.traceback, info = debug.info, profilebegin = function() end, profileend = function() end, setmemorycategory = function() end, resetmemorycategory = function() end }
base.typeof = rt.typeof
function base.type(v) local t = rt.typeof(v) if t == type(v) then return t end return t == "Vector3" and "vector" or "userdata" end
function base.getmetatable(v) return getmetatable(v) end
function base.print(...) rt.output("print", join(...)) end
function base.warn(...) rt.output("warn", join(...)) end
base.task = rt.task
function base.wait(t) local d = rt.wait(math.max(t or 0.03, 0.03)) return d, rt.now end
function base.spawn(f) rt.task.defer(f) end
function base.delay(t, f) rt.task.delay(t, f) end
function base.tick() return host.now() end
function base.time() return rt.now end
base.elapsedTime = base.time
base.shared, base._G = shared, G_
for n, v in T do base[n] = v end
base.Enum = rt.Enum
function base.loadstring() error("loadstring() is not available", 2) end
function base.settings() error("settings() is not available to game scripts", 2) end
function base.UserSettings() return { GetService = function() return { MouseSensitivity = 1 } end } end
base.os = { time = os.time, date = os.date, clock = os.clock, difftime = os.difftime }

local loaded = {} -- ModuleScript record -> { state, value, wait }
local function environment(rec)
	return setmetatable({ script = rec.ud, game = rt.game.ud, workspace = rt.service("Workspace").ud, Game = rt.game.ud, Workspace = rt.service("Workspace").ud, require = rt.require }, { __index = base })
end
local function compile(rec)
	local src = rec.props.Source or ""
	return host.load(src, "=" .. rt.path(rec), environment(rec))
end
function rt.require(m)
	if type(m) == "number" then error("require() of an asset id needs Roblox and is not emulated in StudioR's preview", 2) end
	if type(m) == "string" then error("require() by path is not emulated in StudioR's preview yet. Pass the ModuleScript instead.", 2) end
	local rec = type(m) == "userdata" and REC[m]
	if not rec or rec.cls ~= "ModuleScript" then error("Attempted to call require with invalid argument(s).", 2) end
	local l = loaded[rec]
	if not l then
		l = { done = rt.signal("loaded") }
		loaded[rec] = l
		local fn, err = compile(rec)
		if not fn then l.state = "error" rt.output("error", err, rt.path(rec)) error("Requested module experienced an error while loading", 2) end
		local r = table.pack(pcall(fn))
		if not r[1] then
			l.state = "error"
			rt.fire(l.done)
			rt.output("error", tostring(r[2]), rt.path(rec))
			error("Requested module experienced an error while loading", 2)
		end
		if r.n ~= 2 then l.state = "error" rt.fire(l.done) error("Module code did not return exactly one value", 2) end
		l.state, l.value = "ok", r[2]
		rt.fire(l.done)
	elseif not l.state then
		if l.co == coroutine.running() then error("Requested module was required recursively", 2) end
		l.done:Wait()
	end
	if l.state == "error" then error("Requested module experienced an error while loading", 2) end
	return l.value
end

local started = {}
local queue = {}
local CLIENT = { PlayerGui = true, PlayerScripts = true, Backpack = true }
local function runs(rec)
	if rec.cls ~= "Script" and rec.cls ~= "LocalScript" then return false end
	if rt.read(rec, "Disabled") == true or rec.props.Enabled == false then return false end
	local ctx = rec.cls == "Script" and rt.read(rec, "RunContext")
	local mode = ctx and ctx.Name or "Legacy"
	local top, p = nil, rec
	local mine = false
	while p.parent do
		if CLIENT[p.cls] and rt.localPlayer and p.parent == rt.localPlayer then mine = true end
		if rt.localPlayer and rt.localPlayer.props.Character == p.ud then mine = true end
		top = p
		p = p.parent
	end
	if p.cls ~= "DataModel" then return false end
	if rt.isServer then
		if rec.cls ~= "Script" or mode == "Client" then return false end
		if mode == "Server" then return top.cls ~= "ServerStorage" and top.cls ~= "StarterPlayer" and top.cls ~= "StarterGui" and top.cls ~= "StarterPack" end
		return top.cls == "Workspace" or top.cls == "ServerScriptService"
	end
	if rec.cls == "LocalScript" then return mine or top.cls == "ReplicatedFirst" end
	return mode == "Client" and (mine or top.cls == "ReplicatedFirst" or top.cls == "ReplicatedStorage" or top.cls == "Workspace")
end
local function start(rec)
	if started[rec] or rec.dead or not runs(rec) then return end
	started[rec] = true
	local fn, err = compile(rec)
	if not fn then rt.output("error", err, rt.path(rec)) return end
	rt.spawn(rec, fn)
end
table.insert(rt.added, function(rec) if rec.info.isa.LuaSourceContainer then table.insert(queue, rec) end end)
local function startQueued() for _ = 1, 20 do if #queue == 0 then return end local q = queue queue = {} for _, r in q do start(r) end end end
rt.on(rt.S, "BaseScript").Enabled = function(rec, v) rt.setRaw(rec, "Enabled", v) rec.props.Disabled = not v if v and rt.inGame(rec) then table.insert(queue, rec) end end
rt.on(rt.S, "BaseScript").Disabled = function(rec, v) rt.setRaw(rec, "Disabled", v) rec.props.Enabled = not v if not v and rt.inGame(rec) then table.insert(queue, rec) end end
rt.on(rt.G, "LuaSourceContainer").Source = function() error("The current thread cannot access 'Source' (lacking capability Plugin)", 3) end

-- ------------------------------------------------------------------ joining
local function joinServer(d)
	local p = rt.create("Player", d.name)
	p.props.UserId, p.props.DisplayName, p.props.AccountAge = d.userId, d.name, 100
	p.props.TeamColor = T.BrickColor.new("White")
	p.props.Neutral = true
	for _, c in { "Backpack", "StarterGear", "PlayerGui" } do rt.make(c, c, p) end
	rt.setParent(p, rt.service("Players"))
	local teams = rt.service("Teams")
	for _, t in teams and teams.kids or {} do if t.cls == "Team" and rt.read(t, "AutoAssignable") ~= false then p.ud.Team = t.ud break end end
	fire(rt.service("Players"), "PlayerAdded", p.ud)
	if rt.read(rt.service("Players"), "CharacterAutoLoads") ~= false then rt.loadCharacter(p) end
	return p.id
end
local function copyGui(reset)
	local gui, starter = rt.childNamed(rt.localPlayer, "PlayerGui"), rt.service("StarterGui")
	if not gui or not starter then return end
	if reset then for _, c in table.clone(gui.kids) do if c.info.isa.LayerCollector and rt.read(c, "ResetOnSpawn") ~= false then rt.destroy(c) end end end
	for _, c in starter.kids do
		if not reset or (c.info.isa.LayerCollector and rt.read(c, "ResetOnSpawn") ~= false) then local k = rt.clone(c) if k then rt.setParent(k, gui) end end
	end
end
local function joinClient(id)
	rt.localPlayer = BYID[id]
	local ps = rt.make("PlayerScripts", "PlayerScripts", rt.localPlayer)
	local sp = rt.service("StarterPlayer")
	local from = sp and rt.childNamed(sp, "StarterPlayerScripts")
	copyGui(false)
	for _, c in from and from.kids or {} do local k = rt.clone(c) if k then rt.setParent(k, ps) end end
	for _, top in rt.game.kids do rt.eachDown(top, function(d) if d.info.isa.LuaSourceContainer then table.insert(queue, d) end end) end
end

-- ------------------------------------------------------------------ calls from the host
local ops = {}
function ops.init(d)
	rt.isServer = d.server
	rt.touch = d.touch
	rt.setEnums(d.enums)
	rt.setBrickColors(d.bricks)
	math.randomseed(d.seed)
	return "ok"
end
function ops.load(d)
	rt.silent = true
	local info = rt.classInfo("DataModel")
	rt.apply({ { op = "new", id = "root", cls = info.name, name = d.name, parent = "", p = {} } })
	rt.game = BYID.root
	rt.apply(d.nodes)
	rt.silent = false
	return "ok"
end
function ops.start()
	for _, top in rt.game.kids do rt.eachDown(top, function(d) if d.info.isa.LuaSourceContainer then table.insert(queue, d) end end) end
	startQueued()
	rt.runDeferred()
	return "ok"
end
function ops.join(d)
	local id
	rt.spawn(nil, function() if rt.isServer then id = joinServer(d) else joinClient(d.id) end end)
	startQueued()
	return id or "ok"
end
function ops.step(d)
	for _, t in d.move do
		local r = BYID[t[1]]
		if r then
			r.props.CFrame = T.CFrame.new(table.unpack(t, 2, 13))
			if t[14] then r.vel = vector.create(t[14], t[15], t[16]) end
		end
	end
	for _, h in d.hum do
		local r = BYID[h.id]
		if r then
			r.dir = vector.create(h.d[1], h.d[2], h.d[3])
			if r.grounded ~= h.g then r.grounded = h.g if not h.g then fire(r, "FreeFalling", true) end end
			if h.s ~= r.speed then r.speed = h.s fire(r, "Running", h.s) end
			if h.reached ~= nil then fire(r, "MoveToFinished", h.reached) end
			if h.fell then rt.setHealth(r, 0) end
		end
	end
	if d.cam and not rt.isServer then local c = rt.childNamed(rt.service("Workspace"), "Camera") if c then c.live = T.CFrame.new(table.unpack(d.cam)) end end
	for _, t in d.touch do
		local a, b = BYID[t[2]], BYID[t[3]]
		if a and b then
			local n = t[1] and "Touched" or "TouchEnded"
			if rt.read(a, "CanTouch") ~= false and rt.read(b, "CanTouch") ~= false then fire(a, n, b.ud) fire(b, n, a.ud) end
		end
	end
	rt.step(d.dt)
	startQueued()
	rt.flush()
	return "ok"
end
function ops.apply(d)
	local was = rt.silent
	rt.silent = true
	rt.apply(d.ops)
	rt.silent = was
	for _, o in d.ops do
		if o.op == "set" and o.p.Health and BYID[o.id] and not rt.isServer then
			local r = BYID[o.id]
			fire(r, "HealthChanged", r.props.Health)
			if r.props.Health <= 0 and not r.died then r.died = true fire(r, "Died") end
		end
		if o.op == "set" and o.p.Character and rt.localPlayer and BYID[o.id] == rt.localPlayer and not rt.isServer then
			local c = rt.localPlayer.props.Character
			if c then
				if rt.hadCharacter then copyGui(true) end
				rt.hadCharacter = true
				rt.eachDown(REC[c], function(x) if x.info.isa.LuaSourceContainer then table.insert(queue, x) end end)
				fire(rt.localPlayer, "CharacterAdded", c)
			end
		end
	end
	startQueued()
	return "ok"
end
local function args(d) local o = {} for i = 1, d.n do o[i] = rt.decode(d.a[i]) end return table.unpack(o, 1, d.n) end
function ops.remote(d)
	local r = BYID[d.id]
	if not r then return "gone" end
	if rt.isServer then fire(r, "OnServerEvent", BYID[d.from].ud, args(d)) else fire(r, "OnClientEvent", args(d)) end
	return "ok"
end
function ops.invoke(d)
	local r = BYID[d.id]
	local function reply(ok, ...) local a = table.pack(...) local o = {} for i = 1, a.n do o[i] = rt.encode(a[i]) end rt.flush() host.emit({ op = "reply", call = d.call, to = d.from, ok = ok, a = o, n = a.n }) end
	rt.spawn(r and r.cbOwner, function(...)
		local name = rt.isServer and "OnServerInvoke" or "OnClientInvoke"
		while r and not (r.cb and r.cb[name]) do rt.wait(0) end
		reply(pcall(r.cb[name], ...))
	end, (function() if rt.isServer then return BYID[d.from].ud, args(d) end return args(d) end)())
	return "ok"
end
function ops.reply(d) local co = rt.calls[d.call] rt.calls[d.call] = nil if co then rt.resume(co, d.ok, args(d)) end return "ok" end
function ops.input(d) rt.input(d) return "ok" end
function ops.action(d) rt.runAction(d.name, d.state) return "ok" end
function ops.gui(d)
	local r = BYID[d.id]
	if not r then return "gone" end
	if d.k == "text" then rt.setRaw(r, "Text", d.v) return "ok" end
	if d.k == "Activated" then fire(r, "Activated", nil, 1) fire(r, "MouseButton1Click")
	elseif d.k == "FocusLost" then fire(r, "FocusLost", d.v == true)
	else fire(r, d.k, d.x or 0, d.y or 0) end
	return "ok"
end
-- Things a player does to the world: clicking, prompts, tools. They reach both the server and that player's client.
function ops.act(d)
	local r, p = BYID[d.id], BYID[d.player]
	if not r then return "gone" end
	if d.k == "equip" then if p.props.Character then local c = REC[p.props.Character] if r.parent == c then rt.unequip(c) else rt.equip(c, r) end end
	elseif d.k == "Activated" or d.k == "Deactivated" then fire(r, d.k)
	else fire(r, d.k, p and p.ud) end
	return "ok"
end
-- Parts that fell out of the world are removed, as Workspace.FallenPartsDestroyHeight does.
function ops.fell(d) for _, id in d.ids do local r = BYID[id] if r then rt.destroy(r) end end return "ok" end
function ops.seat(d)
	local h, s = BYID[d.hum], BYID[d.seat]
	if h then h.seat = d.on and s or nil fire(h, "Seated", d.on, d.on and s and s.ud or nil) end
	if s then if d.on then rt.setRaw(s, "Occupant", h.ud) else s.props.Occupant = nil rt.mark(s, "Occupant") rt.changed(s, "Occupant") end end
	return "ok"
end
function ops.drive(d)
	local s = BYID[d.id]
	if s then for k, v in { ThrottleFloat = d.t, Throttle = math.sign(d.t), SteerFloat = d.s, Steer = math.sign(d.s) } do rt.setRaw(s, k, v) end end
	return "ok"
end
function ops.leave(d)
	local p = BYID[d.id]
	fire(rt.service("Players"), "PlayerRemoving", p.ud)
	return "ok"
end
function ops.close() for _, c in rt.closers do rt.spawn(c.owner, c.fn) end return "ok" end
-- Which methods and events have code behind them, for docs/compatibility/preview.md.
function ops.coverage()
	local methods, events = {}, {}
	for cls, list in rt.METHODS do local names = {} for k in list do table.insert(names, k) end table.sort(names) methods[cls] = names end
	for e in rt.EVENTS do table.insert(events, e) end
	table.sort(events)
	return host.jsonencode({ methods = methods, events = events })
end
-- Runs a line typed in the console, or a test's code.
function ops.eval(d)
	local env = setmetatable({ script = nil, game = rt.game.ud, workspace = rt.service("Workspace").ud, require = rt.require }, { __index = base, __newindex = function(_, k, v) G_[k] = v rawset(base, k, v) end })
	local fn, err = host.load("return " .. d.code, "=console", env)
	if not fn then fn, err = host.load(d.code, "=console", env) end
	if not fn then return "error: " .. err end
	local out = "(running)"
	rt.spawn(nil, function() local r = table.pack(pcall(fn)) if r[1] then out = r.n > 1 and join(table.unpack(r, 2, r.n)) or "" else out = "error: " .. tostring(r[2]) end end)
	startQueued()
	return out
end
function ops.stats() return host.jsonencode({ memory = host.memory(), time = rt.now }) end

function __dispatch(op, payload)
	local f = ops[op]
	if not f then error("unknown call " .. op) end
	local r = f(host.jsondecode(payload))
	rt.flush()
	return r
end
