-- Behaviour of the parts of Roblox's API that the preview emulates. Anything not here raises a clear error when
-- called, so a script never appears to work because of something StudioR made up.
local host, rt = __host, __rt
local T, M, G, S, on, get, REC, BYID = rt.T, rt.M, rt.G, rt.S, rt.on, rt.get, rt.REC, rt.BYID
local read, setRaw, fire, signalOf, is, vec = rt.read, rt.setRaw, rt.fireOn, rt.signalOf, rt.is, vector.create
local function events(...) for _, e in { ... } do rt.EVENTS[e] = true end end

-- ------------------------------------------------------------------ scheduler
rt.now = 0
local owners = setmetatable({}, { __mode = "k" }) -- thread -> script record
local timers = {}
local waiting = setmetatable({}, { __mode = "k" })
local cancelled = setmetatable({}, { __mode = "k" })
rt.current = nil
function rt.currentScript() return owners[coroutine.running()] or rt.current end

function rt.output(level, text, script, trace) host.emit({ op = "out", level = level, text = text, script = script or (rt.currentScript() and rt.path(rt.currentScript())) or "", trace = trace or "" }) end
local onced = {}
function rt.once(key, text) if not onced[key] then onced[key] = true rt.output("info", text) end end

local function resume(co, ...)
	if cancelled[co] then return end
	local owner = owners[co]
	if owner and owner.dead then return end
	local before = rt.current
	rt.current = owner
	local ok, err = coroutine.resume(co, ...)
	rt.current = before
	if not ok then
		rt.output("error", tostring(err), owner and rt.path(owner) or "", debug.traceback(co))
	end
end
rt.resume = resume
function rt.resumeWaiting(co, ...) resume(co, ...) end
function rt.spawn(owner, fn, ...)
	local co
	if type(fn) == "thread" then co = fn else co = coroutine.create(fn) end
	owners[co] = owners[co] or owner or rt.currentScript()
	resume(co, ...)
	return co
end
local function at(t, co, args) table.insert(timers, { t = t, co = co, args = args, n = #timers }) end
function rt.wait(t)
	local started = rt.now
	t = math.max(t or 0, 0)
	at(rt.now + t, coroutine.running())
	coroutine.yield()
	return math.max(rt.now - started, t)
end
local deferred = {}
local function runDeferred()
	for _ = 1, 20 do
		if #deferred == 0 then return end
		local list = deferred
		deferred = {}
		for _, d in list do resume(d.co, table.unpack(d.args, 1, d.args.n)) end
	end
end
rt.runDeferred = runDeferred
local function newThread(f)
	local co = type(f) == "thread" and f or (type(f) == "function" and coroutine.create(f))
	if not co then error("invalid argument #1 (function or thread expected, got " .. rt.typeof(f) .. ")", 3) end
	owners[co] = owners[co] or rt.currentScript()
	return co
end
local task = {}
function task.spawn(f, ...) local co = newThread(f) resume(co, ...) return co end
function task.defer(f, ...) local co = newThread(f) table.insert(deferred, { co = co, args = table.pack(...) }) return co end
function task.delay(t, f, ...) local co = newThread(f) at(rt.now + math.max(t or 0, 0), co, table.pack(...)) return co end
function task.wait(t) return rt.wait(t) end
function task.cancel(co) cancelled[co] = true pcall(coroutine.close, co) end
function task.synchronize() end
function task.desynchronize() end
rt.task = task
local function runTimers()
	if #timers == 0 then return end
	local due, keep = {}, {}
	for _, x in timers do table.insert(x.t <= rt.now + 1e-6 and due or keep, x) end
	timers = keep
	table.sort(due, function(a, b) if a.t == b.t then return a.n < b.n end return a.t < b.t end)
	for _, x in due do
		if x.args then resume(x.co, table.unpack(x.args, 1, x.args.n)) else resume(x.co) end
	end
end

-- Questions about the world first send whatever this script has just changed, so a part can be hit the line after it is made.
local function ask(op, v) rt.flush() return host.sync(op, v) end

-- ------------------------------------------------------------------ parts
events("Touched", "TouchEnded")
local BP, bpG, bpS = on(M, "BasePart"), on(G, "BasePart"), on(S, "BasePart")
local CF = T.CFrame
local function cframe(rec) return read(rec, "CFrame") or CF.identity end
local function setCF(rec, v)
	if rt.typeof(v) ~= "CFrame" then error("Unable to assign property CFrame. CFrame expected, got " .. rt.typeof(v), 3) end
	rec.props.CFrame = v
	rt.mark(rec, "CFrame")
	rt.changed(rec, "CFrame")
	rt.changed(rec, "Position")
end
bpS.CFrame = setCF
function bpG.Position(r) return cframe(r).Position end
function bpS.Position(r, v)
	if rt.typeof(v) ~= "Vector3" then error("Unable to assign property Position. Vector3 expected, got " .. rt.typeof(v), 3) end
	setCF(r, cframe(r).Rotation + v)
end
function bpG.Orientation(r) local x, y, z = cframe(r):ToOrientation() return vec(math.deg(x), math.deg(y), math.deg(z)) end
function bpS.Orientation(r, v) setCF(r, CF.new(cframe(r).Position) * CF.fromOrientation(math.rad(v.X), math.rad(v.Y), math.rad(v.Z))) end
function bpG.Rotation(r) local x, y, z = cframe(r):ToEulerAnglesXYZ() return vec(math.deg(x), math.deg(y), math.deg(z)) end
function bpS.Rotation(r, v) setCF(r, CF.new(cframe(r).Position) * CF.Angles(math.rad(v.X), math.rad(v.Y), math.rad(v.Z))) end
function bpS.Size(r, v)
	if rt.typeof(v) ~= "Vector3" then error("Unable to assign property Size. Vector3 expected, got " .. rt.typeof(v), 3) end
	setRaw(r, "Size", vec(math.max(v.X, 0.001), math.max(v.Y, 0.001), math.max(v.Z, 0.001)))
end
function bpG.BrickColor(r) return T.BrickColor.new(read(r, "Color")) end
function bpS.BrickColor(r, v) if type(v) == "string" then v = T.BrickColor.new(v) end setRaw(r, "Color", v.Color) rt.changed(r, "BrickColor") end
local ZERO = vec(0, 0, 0)
function bpG.AssemblyLinearVelocity(r) return r.vel or ZERO end
function bpS.AssemblyLinearVelocity(r, v) r.vel = v rt.emit({ op = "phys", id = r.id, k = "vel", v = { v.X, v.Y, v.Z } }) end
bpG.Velocity, bpS.Velocity = bpG.AssemblyLinearVelocity, bpS.AssemblyLinearVelocity
function bpG.AssemblyAngularVelocity(r) return r.avel or ZERO end
function bpS.AssemblyAngularVelocity(r, v) r.avel = v rt.emit({ op = "phys", id = r.id, k = "avel", v = { v.X, v.Y, v.Z } }) end
local function mass(r) local s, p = read(r, "Size"), read(r, "CustomPhysicalProperties") return s.X * s.Y * s.Z * (p and p.Density or 0.7) end
bpG.Mass, bpG.AssemblyMass = mass, mass
function bpG.AssemblyRootPart(r) return r.ud end
function bpG.ExtentsSize(r) return read(r, "Size") end
function bpG.AssemblyCenterOfMass(r) return cframe(r).Position end
function BP.GetMass(self) return mass(get(self)) end
function BP.ApplyImpulse(self, v) rt.emit({ op = "phys", id = get(self).id, k = "imp", v = { v.X, v.Y, v.Z } }) end
function BP.ApplyAngularImpulse(self, v) rt.emit({ op = "phys", id = get(self).id, k = "aimp", v = { v.X, v.Y, v.Z } }) end
function BP.GetVelocityAtPosition(self) return get(self).vel or ZERO end
function BP.GetTouchingParts(self) return rt.partsFrom(ask("overlap", { id = get(self).id, vm = rt.isServer })) end
function BP.SetNetworkOwner() end
function BP.SetNetworkOwnershipAuto() end
function BP.GetNetworkOwner() return nil end
function BP.CanSetNetworkOwnership(self) return not read(get(self), "Anchored") end
function BP.GetConnectedParts(self) return { self } end
function BP.CanCollideWith(self, o) return read(get(self), "CanCollide") and read(get(o), "CanCollide") end
local PV = on(M, "PVInstance")

-- ------------------------------------------------------------------ models
local MD, mdG, mdS = on(M, "Model"), on(G, "Model"), on(S, "Model")
local function parts(rec) local o = {} rt.eachDown(rec, function(d) if d.info.isa.BasePart and d.cls ~= "Terrain" then table.insert(o, d) end end) return o end
rt.partsOf = parts
local function bounds(rec, frame)
	local lo, hi
	for _, p in parts(rec) do
		local c = frame:Inverse() * cframe(p)
		local h = read(p, "Size") / 2
		local e = c.RightVector:Abs() * h.X + c.UpVector:Abs() * h.Y + c.LookVector:Abs() * h.Z
		lo = lo and lo:Min(c.Position - e) or c.Position - e
		hi = hi and hi:Max(c.Position + e) or c.Position + e
	end
	return lo or ZERO, hi or ZERO
end
local function primary(rec) local p = read(rec, "PrimaryPart") return p and REC[p] end
local function pivot(rec)
	if rec.info.isa.BasePart then return cframe(rec) * (read(rec, "PivotOffset") or CF.identity) end
	local p = primary(rec)
	if p then return cframe(p) * (read(p, "PivotOffset") or CF.identity) end
	if rec.props.WorldPivotData then return rec.props.WorldPivotData end
	if rec.pivot then return rec.pivot end
	local lo, hi = bounds(rec, CF.identity)
	return CF.new((lo + hi) / 2)
end
function PV.GetPivot(self) return pivot(get(self)) end
function PV.PivotTo(self, target)
	local rec = get(self)
	if rec.info.isa.BasePart then return setCF(rec, target * (read(rec, "PivotOffset") or CF.identity):Inverse()) end
	local d = target * pivot(rec):Inverse()
	for _, p in parts(rec) do setCF(p, d * cframe(p)) end
	rec.pivot = target
	if rec.props.WorldPivotData then rec.props.WorldPivotData = target end
	local hum = rt.humanoidOf(rec)
	if hum then rt.emit({ op = "teleport", id = rec.id }) end
end
function mdG.WorldPivot(r) return pivot(r) end
function mdS.WorldPivot(r, v) r.pivot = v setRaw(r, "WorldPivotData", v) end
function MD.GetPrimaryPartCFrame(self) local p = primary(get(self)) if not p then error("Model:GetPrimaryPartCFrame() failed because no PrimaryPart has been set, or the PrimaryPart no longer exists.", 2) end return cframe(p) end
function MD.SetPrimaryPartCFrame(self, c) PV.PivotTo(self, c) end
function MD.MoveTo(self, p) PV.PivotTo(self, pivot(get(self)).Rotation + p) end
function MD.TranslateBy(self, d) PV.PivotTo(self, pivot(get(self)) + d) end
function MD.GetExtentsSize(self) local r = get(self) local lo, hi = bounds(r, primary(r) and cframe(primary(r)).Rotation or CF.identity) return hi - lo end
function MD.GetBoundingBox(self)
	local r = get(self)
	local f = primary(r) and cframe(primary(r)).Rotation or CF.identity
	local lo, hi = bounds(r, f)
	return f * CF.new((lo + hi) / 2), hi - lo
end
function MD.GetScale(self) return get(self).scale or 1 end
function MD.ScaleTo(self, k)
	local r = get(self)
	local f, p = k / (r.scale or 1), pivot(r)
	r.scale = k
	for _, x in parts(r) do
		local c = p:Inverse() * cframe(x)
		setCF(x, p * (c.Rotation + c.Position * f))
		setRaw(x, "Size", read(x, "Size") * f)
	end
end
function MD.BreakJoints(self) local h = rt.humanoidOf(get(self)) if h then rt.setHealth(h, 0) end end

local atG, atS = on(G, "Attachment"), on(S, "Attachment")
local function acf(r) return read(r, "CFrame") or CF.identity end
local function pcf(r) local p = r.parent if not p then return CF.identity end return p.info.isa.BasePart and cframe(p) or p.cls == "Attachment" and pcf(p) * acf(p) or CF.identity end
function atG.Position(r) return acf(r).Position end
function atS.Position(r, v) setRaw(r, "CFrame", acf(r).Rotation + v) end
function atG.Orientation(r) local x, y, z = acf(r):ToOrientation() return vec(math.deg(x), math.deg(y), math.deg(z)) end
function atS.Orientation(r, v) setRaw(r, "CFrame", CF.new(acf(r).Position) * CF.fromOrientation(math.rad(v.X), math.rad(v.Y), math.rad(v.Z))) end
function atG.WorldCFrame(r) return pcf(r) * acf(r) end
function atS.WorldCFrame(r, v) setRaw(r, "CFrame", pcf(r):Inverse() * v) end
function atG.WorldPosition(r) return (pcf(r) * acf(r)).Position end
function atS.WorldPosition(r, v) setRaw(r, "CFrame", acf(r).Rotation + pcf(r):PointToObjectSpace(v)) end
function atG.Axis(r) return acf(r).RightVector end
function atG.SecondaryAxis(r) return acf(r).UpVector end

-- ------------------------------------------------------------------ workspace queries
local WS, wsG = on(M, "WorldRoot"), on(G, "Workspace")
local function filter(p)
	local ids, ex = {}, true
	if p then
		ex = p.FilterType.Name == "Exclude" or p.FilterType.Name == "Blacklist"
		for i, x in p.FilterDescendantsInstances do ids[i] = REC[x] and REC[x].id or "" end
	end
	return { ids = ids, exclude = ex, solid = p ~= nil and p.RespectCanCollide == true, client = not rt.isServer }
end
function rt.partsFrom(list) local o = {} for _, id in list or {} do local r = BYID[id] if r then table.insert(o, r.ud) end end return o end
function WS.Raycast(_, origin, dir, p)
	if rt.typeof(origin) ~= "Vector3" or rt.typeof(dir) ~= "Vector3" then error("invalid argument to 'Raycast' (Vector3 expected)", 2) end
	local f = filter(p)
	f.o, f.d = { origin.X, origin.Y, origin.Z }, { dir.X, dir.Y, dir.Z }
	local h = ask("ray", f)
	if type(h) ~= "table" or not h.id then return nil end
	local r = BYID[h.id]
	if not r then return nil end
	return rt.newRaycastResult({ Instance = r.ud, Position = vec(h.p[1], h.p[2], h.p[3]), Normal = vec(h.n[1], h.n[2], h.n[3]), Distance = h.t, Material = r.cls == "Terrain" and rt.Enum.Material.Grass or read(r, "Material") })
end
function WS.Spherecast(self, origin, _, dir, p) return WS.Raycast(self, origin, dir, p) end
function WS.FindPartOnRay(self, ray, ignore)
	local p = T.RaycastParams.new()
	if ignore then p.FilterDescendantsInstances = { ignore } end
	local h = WS.Raycast(self, ray.Origin, ray.Direction, p)
	if h then return h.Instance, h.Position, h.Normal, h.Material end
	return nil, ray.Origin + ray.Direction
end
function WS.GetPartBoundsInBox(_, c, size, p) local f = filter(p) f.c = { c:GetComponents() } f.s = { size.X, size.Y, size.Z } return rt.partsFrom(ask("box", f)) end
function WS.GetPartBoundsInRadius(_, pos, r, p) local f = filter(p) f.p, f.r = { pos.X, pos.Y, pos.Z }, r return rt.partsFrom(ask("ball", f)) end
function WS.GetPartsInPart(_, part, p) local f = filter(p) f.id = get(part).id return rt.partsFrom(ask("overlap", f)) end
function wsG.CurrentCamera(r) local c = rt.childNamed(r, "Camera") return c and c.ud end
function wsG.DistributedGameTime() return rt.now end
function wsG.Terrain(r) for _, c in r.kids do if c.cls == "Terrain" then return c.ud end end return nil end
on(M, "Workspace").GetServerTimeNow = function() return os.time() + rt.now % 1 end
on(M, "Workspace").GetRealPhysicsFPS = function() return 60 end

local TR = on(M, "Terrain")
local function terrain(self, d) d.op = "terrain" d.id = get(self).id rt.emit(d) end
function TR.FillBlock(self, c, s, m) terrain(self, { k = "block", c = { c:GetComponents() }, s = { s.X, s.Y, s.Z }, m = m.Name }) end
function TR.FillBall(self, p, r, m) terrain(self, { k = "ball", p = { p.X, p.Y, p.Z }, r = r, m = m.Name }) end
function TR.FillCylinder(self, c, h, r, m) terrain(self, { k = "cyl", c = { c:GetComponents() }, h = h, r = r, m = m.Name }) end
function TR.FillWedge(self, c, s, m) terrain(self, { k = "wedge", c = { c:GetComponents() }, s = { s.X, s.Y, s.Z }, m = m.Name }) end
local function region(r)
	local low = r.CFrame.Position - r.Size / 2
	return { math.round(low.X / 4), math.round(low.Y / 4), math.round(low.Z / 4) }, { math.round(r.Size.X / 4), math.round(r.Size.Y / 4), math.round(r.Size.Z / 4) }
end
function TR.WriteVoxels(self, r, resolution, materials, occupancy)
	if resolution ~= 4 then error("Resolution has to equal 4", 2) end
	local at, n = region(r)
	if #materials ~= n[1] or #materials[1] ~= n[2] or #materials[1][1] ~= n[3] then error("Dimensions of materials array should match region", 2) end
	local runs, last, fill, count = {}, nil, nil, 0
	for y = 1, n[2] do for z = 1, n[3] do for x = 1, n[1] do
		local m, o = materials[x][y][z], occupancy[x][y][z]
		if m == last and o == fill then count += 1 else
			if last then table.insert(runs, { last.Name, fill, count }) end
			last, fill, count = m, o, 1
		end
	end end end
	table.insert(runs, { last.Name, fill, count })
	terrain(self, { k = "voxels", at = at, n = n, runs = runs })
end
function TR.ReadVoxels(self, r, resolution)
	if resolution ~= 4 then error("Resolution has to equal 4", 2) end
	local at, n = region(r)
	local flat = ask("voxels", { at = at, n = n })
	local materials, occupancy, i = {}, {}, 1
	for x = 1, n[1] do materials[x], occupancy[x] = {}, {} for y = 1, n[2] do materials[x][y], occupancy[x][y] = {}, {} end end
	materials.Size, occupancy.Size = vec(n[1], n[2], n[3]), vec(n[1], n[2], n[3])
	for y = 1, n[2] do for z = 1, n[3] do for x = 1, n[1] do
		materials[x][y][z], occupancy[x][y][z] = rt.Enum.Material[flat[i]], flat[i + 1]
		i += 2
	end end end
	return materials, occupancy
end
function TR.WorldToCell(_, p) return vec(p.X // 4, p.Y // 4, p.Z // 4) end
function TR.CellCenterToWorld(_, x, y, z) return vec(x * 4 + 2, y * 4 + 2, z * 4 + 2) end
function TR.Clear(self) terrain(self, { k = "clear" }) end

-- ------------------------------------------------------------------ humanoids
events("Died", "HealthChanged", "Running", "Jumping", "StateChanged", "MoveToFinished", "Seated", "FreeFalling")
local HM, hmG, hmS = on(M, "Humanoid"), on(G, "Humanoid"), on(S, "Humanoid")
function rt.humanoidOf(model) for _, c in model.kids do if c.cls == "Humanoid" then return c end end return nil end
function rt.setHealth(rec, v)
	local max = read(rec, "MaxHealth")
	local h = math.clamp(v, 0, max)
	local old = rec.props.Health or max
	if h == old then return end
	setRaw(rec, "Health", h)
	fire(rec, "HealthChanged", h)
	if h <= 0 and not rec.died then
		rec.died = true
		rt.emit({ op = "died", id = rec.id })
		fire(rec, "Died")
		if rt.isServer and rt.onDied then rt.onDied(rec) end
	end
end
function hmG.Health(r) return r.props.Health or read(r, "MaxHealth") end
function hmS.Health(r, v) rt.setHealth(r, v) end
function hmS.MaxHealth(r, v) local full = hmG.Health(r) >= read(r, "MaxHealth") setRaw(r, "MaxHealth", v) if full and v > 0 then r.props.Health = v rt.mark(r, "Health") elseif hmG.Health(r) > v then rt.setHealth(r, v) end end
local function root(r) local m = r.parent return m and (rt.childNamed(m, "HumanoidRootPart") or primary(m)) end
function hmG.RootPart(r) local p = root(r) return p and p.ud end
function hmG.MoveDirection(r) return r.dir or ZERO end
function hmG.FloorMaterial(r) return r.grounded == false and rt.Enum.Material.Air or rt.Enum.Material.Plastic end
function hmG.Jump(r) return r.jump == true end
function hmS.Jump(r, v) if v then rt.emit({ op = "hum", id = r.id, k = "jump" }) fire(r, "Jumping", true) end end
function hmG.SeatPart(r) return r.seat and r.seat.ud end
function HM.TakeDamage(self, n)
	local r = get(self)
	for _, c in r.parent and r.parent.kids or {} do if c.cls == "ForceField" then return end end
	rt.setHealth(r, hmG.Health(r) - n)
end
function HM.MoveTo(self, p, part)
	local r = get(self)
	if part then p = cframe(get(part)).Position + p end
	r.goal = p
	rt.emit({ op = "hum", id = r.id, k = "moveTo", v = { p.X, p.Y, p.Z } })
end
function HM.Move(self, d) local r = get(self) r.dir = d rt.emit({ op = "hum", id = r.id, k = "move", v = { d.X, d.Y, d.Z } }) end
function HM.GetState(self) local r = get(self) return r.died and rt.Enum.HumanoidStateType.Dead or r.grounded == false and rt.Enum.HumanoidStateType.Freefall or rt.Enum.HumanoidStateType.Running end
function HM.ChangeState(self, s) local r = get(self) if s.Name == "Jumping" then hmS.Jump(r, true) elseif s.Name == "Dead" then rt.setHealth(r, 0) end end
function HM.SetStateEnabled() end
function HM.GetStateEnabled() return true end
function HM.EquipTool(self, tool) local r = get(self) rt.equip(r.parent, get(tool)) end
function HM.UnequipTools(self) rt.unequip(get(self).parent) end
function HM.AddAccessory(self, a) rt.setParent(get(a), get(self).parent) end
function HM.GetAccessories(self) local o = {} for _, c in get(self).parent.kids do if c.cls == "Accessory" then table.insert(o, c.ud) end end return o end
function HM.ApplyDescription() rt.once("desc", "Avatar clothing and body changes need Roblox's servers, so ApplyDescription does nothing in the preview.") end
-- Animations. Roblox downloads a clip by its id. The preview uses the KeyframeSequence in the game that has the same id in its
-- AssetId attribute, or one registered from a script, and says so when there is neither.
local running, registered = {}, {}
local function clipFor(id)
	if registered[id] then return registered[id] end
	local want, name, found = string.match(id or "", "^rbxassetid://(%d+)$") or string.match(id or "", "id=(%d+)"), string.match(id or "", "^studior://clip/(.+)$"), nil
	rt.eachDown(rt.game, function(d) if d.cls == "KeyframeSequence" and (name and d.name == name or want and tostring(d.attrs.AssetId or "") == want) then found = d end end)
	return found
end
local function modelOf(r) while r and r.cls ~= "Model" do r = r.parent end return r end
local function send(r, k, fade)
	if r.clip and r.model then rt.emit({ op = "track", id = r.id, k = k, model = r.model.id, clip = r.clip.id, at = r.at, loop = r.looped, weight = r.weight, fade = fade or 0.1, priority = r.priority }) end
end
local function track(self, anim)
	local t = rt.create("AnimationTrack", "Animation")
	local a = get(anim)
	t.name, t.anim, t.model, t.at, t.speed, t.weight, t.marks, t.length = a.name, anim, modelOf(get(self)), 0, 1, 1, {}, 0
	local content = a.props.AnimationContent
	t.clip = clipFor(a.props.AnimationId or content and content.Uri)
	t.looped, t.priority = false, 2
	if t.clip then
		t.looped = read(t.clip, "Loop") ~= false
		t.priority = (read(t.clip, "Priority") or { Value = 2 }).Value
		for _, k in t.clip.kids do if k.cls == "Keyframe" then
			local at = read(k, "Time") or 0
			t.length = math.max(t.length, at)
			table.insert(t.marks, { at = at, name = k.name, kids = k.kids })
		end end
		table.sort(t.marks, function(x, y) return x.at < y.at end)
	else
		rt.once("anim", "An animation that is stored on Roblox has nothing to show here. Make one with the Animate tool, or test in Roblox.")
	end
	return t.ud
end
HM.LoadAnimation = track
on(M, "Animator").LoadAnimation = track
local function playing(self) local m, o = modelOf(get(self)), {} for r in running do if r.model == m then table.insert(o, r.ud) end end return o end
HM.GetPlayingAnimationTracks = playing
on(M, "Animator").GetPlayingAnimationTracks = playing
events("Stopped", "Ended", "DidLoop", "KeyframeReached")
local TK, tkG, tkS = on(M, "AnimationTrack"), on(G, "AnimationTrack"), on(S, "AnimationTrack")
function TK.Play(self, fade, weight, speed) local r = get(self) r.at, r.weight, r.speed = 0, weight or 1, speed or 1 running[r] = true send(r, "play", fade) end
local function stop(r, fade) if running[r] then running[r] = nil send(r, "stop", fade) fire(r, "Stopped") fire(r, "Ended") end end
function TK.Stop(self, fade) stop(get(self), fade) end
function TK.AdjustSpeed(self, v) get(self).speed = v or 1 end
function TK.AdjustWeight(self, v) local r = get(self) r.weight = v or 1 end
function TK.GetTimeOfKeyframe(self, n) for _, k in get(self).marks do if k.name == n then return k.at end end error("Could not find a keyframe by that name!", 2) end
function TK.GetMarkerReachedSignal(self, n) return signalOf(get(self), "marker" .. n) end
function tkG.IsPlaying(r) return running[r] == true end
function tkG.Length(r) return r.length end
function tkG.Speed(r) return r.speed end
function tkG.WeightCurrent(r) return r.weight end
function tkG.WeightTarget(r) return r.weight end
function tkG.Animation(r) return r.anim end
function tkG.TimePosition(r) return r.at end
function tkS.TimePosition(r, v) r.at = v end
function tkG.Looped(r) return r.looped end
function tkS.Looped(r, v) r.looped = v end
function tkG.Priority(r) return rt.Enum.AnimationPriority:FromValue(r.priority) end
function tkS.Priority(r, v) r.priority = v.Value end
function rt.stepTracks(dt)
	for r in running do
		local from = r.at
		r.at += dt * r.speed
		if r.length > 0 or not r.clip then
			for _, k in r.marks do if k.at > from and k.at <= r.at or from == 0 and k.at == 0 then
				fire(r, "KeyframeReached", k.name)
				for _, m in k.kids do if m.cls == "KeyframeMarker" then rt.fire(signalOf(r, "marker" .. m.name), read(m, "Value")) end end
			end end
			if r.at >= r.length then if r.looped and r.clip then r.at %= r.length fire(r, "DidLoop") else r.at = r.length stop(r) continue end end
		end
		send(r, "set")
	end
end
for _, c in { "Motor6D", "AnimationConstraint" } do on(G, c).Transform = function(r) return r.props.Transform or CF.identity end end
local KP = on(M, "KeyframeSequenceProvider")
function KP.RegisterKeyframeSequence(_, seq) local id = "studior-temp://" .. get(seq).id registered[id] = get(seq) return id end
KP.RegisterActiveKeyframeSequence = KP.RegisterKeyframeSequence
on(M, "KeyframeSequence").GetKeyframes = function(self) return self:GetChildren() end
on(M, "Keyframe").GetPoses = function(self) return self:GetChildren() end
on(M, "Pose").GetSubPoses = function(self) return self:GetChildren() end

-- ------------------------------------------------------------------ players and characters
events("PlayerAdded", "PlayerRemoving", "CharacterAdded", "CharacterRemoving", "CharacterAppearanceLoaded", "Chatted", "Idled")
local PS, psG = on(M, "Players"), on(G, "Players")
function psG.LocalPlayer() return not rt.isServer and rt.localPlayer and rt.localPlayer.ud or nil end
function psG.NumPlayers(r) return #PS.GetPlayers(r.ud) end
function psG.MaxPlayers(r) return r.props.MaxPlayers or 12 end
function PS.GetPlayers(self) local o = {} for _, c in get(self).kids do if c.cls == "Player" then table.insert(o, c.ud) end end return o end
PS.getPlayers = PS.GetPlayers
function PS.GetPlayerByUserId(self, id) for _, c in get(self).kids do if c.cls == "Player" and c.props.UserId == id then return c.ud end end return nil end
function PS.GetPlayerFromCharacter(self, ch)
	if ch == nil then return nil end
	for _, c in get(self).kids do if c.cls == "Player" and c.props.Character == ch then return c.ud end end
	return nil
end
PS.playerFromCharacter = PS.GetPlayerFromCharacter
function PS.GetUserThumbnailAsync() return "", true end
local PL, plG, plS = on(M, "Player"), on(G, "Player"), on(S, "Player")
function plG.Character(r) return r.props.Character end
function plS.Character(r, v) setRaw(r, "Character", v) if v == nil then r.props.Character = nil end end
function PL.GetMouse() return rt.mouse() end
function PL.Kick(self, msg) rt.emit({ op = "kick", id = get(self).id, v = msg or "You were kicked from this experience" }) end
function PL.DistanceFromCharacter(self, p) local c = get(self).props.Character local h = c and rt.childNamed(REC[c], "Head") return h and (cframe(h).Position - p).Magnitude or 0 end
function PL.IsInGroup() return false end
function PL.IsInGroupAsync() return false end
function PL.GetRankInGroup() return 0 end
function PL.GetRankInGroupAsync() return 0 end
function PL.GetRoleInGroup() return "Guest" end
function PL.IsFriendsWith() return false end
function PL.GetNetworkPing() return 0 end
function PL.GetJoinData() return {} end
function PL.HasAppearanceLoaded() return true end
function PL.ClearCharacterAppearance() end
function PL.LoadCharacter(self) rt.loadCharacter(get(self)) end
PL.LoadCharacterAsync = PL.LoadCharacter
function PL.LoadCharacterWithHumanoidDescription(self) rt.loadCharacter(get(self)) end

local SKIN, SHIRT, LEGS = T.Color3.fromRGB(245, 205, 48), T.Color3.fromRGB(52, 120, 200), T.Color3.fromRGB(60, 70, 90)
-- The fifteen parts and joints of an R15 character, in the plain blocky build. Avatars and clothing come from Roblox's servers, not from here.
local BODY = {
	{ "HumanoidRootPart", vec(2, 2, 1), vec(0, 0, 0), SHIRT }, { "LowerTorso", vec(2, 0.4, 1), vec(0, -0.8, 0), LEGS }, { "UpperTorso", vec(2, 1.6, 1), vec(0, 0.2, 0), SHIRT }, { "Head", vec(1.2, 1.2, 1.2), vec(0, 1.6, 0), SKIN },
}
local JOINTS = { { "Root", "HumanoidRootPart", "LowerTorso", vec(0, -1, 0) }, { "Waist", "LowerTorso", "UpperTorso", vec(0, -0.6, 0) }, { "Neck", "UpperTorso", "Head", vec(0, 1, 0) } }
for side, x in { Left = -1, Right = 1 } do
	table.insert(BODY, { side .. "UpperArm", vec(1, 1, 1), vec(1.5 * x, 0.5, 0), SHIRT })
	table.insert(BODY, { side .. "LowerArm", vec(1, 0.8, 1), vec(1.5 * x, -0.4, 0), SKIN })
	table.insert(BODY, { side .. "Hand", vec(1, 0.2, 1), vec(1.5 * x, -0.9, 0), SKIN })
	table.insert(BODY, { side .. "UpperLeg", vec(1, 1, 1), vec(0.5 * x, -1.5, 0), LEGS })
	table.insert(BODY, { side .. "LowerLeg", vec(1, 0.8, 1), vec(0.5 * x, -2.4, 0), LEGS })
	table.insert(BODY, { side .. "Foot", vec(1, 0.2, 1), vec(0.5 * x, -2.9, 0), LEGS })
	table.insert(JOINTS, { side .. "Shoulder", "UpperTorso", side .. "UpperArm", vec(1.5 * x, 0.6, 0) })
	table.insert(JOINTS, { side .. "Elbow", side .. "UpperArm", side .. "LowerArm", vec(1.5 * x, 0, 0) })
	table.insert(JOINTS, { side .. "Wrist", side .. "LowerArm", side .. "Hand", vec(1.5 * x, -0.8, 0) })
	table.insert(JOINTS, { side .. "Hip", "LowerTorso", side .. "UpperLeg", vec(0.5 * x, -1, 0) })
	table.insert(JOINTS, { side .. "Knee", side .. "UpperLeg", side .. "LowerLeg", vec(0.5 * x, -2, 0) })
	table.insert(JOINTS, { side .. "Ankle", side .. "LowerLeg", side .. "Foot", vec(0.5 * x, -2.8, 0) })
end
function rt.buildCharacter(name, where)
	local m = rt.create("Model", name)
	local by, spot = {}, {}
	for _, b in BODY do
		spot[b[1]] = b[3]
		by[b[1]] = rt.make("MeshPart", b[1], m, { Size = b[2], CFrame = where + where:VectorToWorldSpace(b[3]), Transparency = b[1] == "HumanoidRootPart" and 1 or 0, CanCollide = b[1] == "UpperTorso" or b[1] == "LowerTorso" or b[1] == "Head", Color = b[4], Anchored = false })
	end
	for _, j in JOINTS do
		rt.make("Motor6D", j[1], by[j[3]], { Part0 = by[j[2]].ud, Part1 = by[j[3]].ud, C0 = CF.new(j[4] - spot[j[2]]), C1 = CF.new(j[4] - spot[j[3]]) })
	end
	m.props.PrimaryPart = by.Head.ud
	local h = rt.make("Humanoid", "Humanoid", m, { RigType = rt.Enum.HumanoidRigType.R15, HipHeight = 2 })
	rt.make("Animator", "Animator", h)
	return m, h
end
local function service(cls) return rt.service(cls) end
local function spawnPoint(player)
	local spots = {}
	rt.eachDown(service("Workspace"), function(d) if d.cls == "SpawnLocation" and read(d, "Enabled") ~= false then
		local neutral = read(d, "Neutral")
		if neutral ~= false or (player.props.TeamColor and player.props.TeamColor == read(d, "TeamColor")) then table.insert(spots, d) end
	end end)
	if #spots == 0 then return CF.new(0, 100, 0) end
	local s = spots[math.random(#spots)]
	local c = cframe(s)
	return CF.new(c.Position + vec(0, read(s, "Size").Y / 2 + 3.1, 0)) * CF.fromAxisAngle(vec(0, 1, 0), select(2, c:ToOrientation()))
end
function rt.loadCharacter(player)
	if player.dead then return end
	local old = player.props.Character
	if old then fire(player, "CharacterRemoving", old) if REC[old] then rt.destroy(REC[old]) end end
	local bp = rt.childNamed(player, "Backpack")
	if bp then for _, c in table.clone(bp.kids) do rt.destroy(c) end end
	local starter = rt.childNamed(service("StarterPlayer") or player, "StarterCharacter")
	local m, h
	if starter then m = rt.clone(starter) m.name = player.name h = rt.humanoidOf(m) else m, h = rt.buildCharacter(player.name, spawnPoint(player)) end
	if h then
		local sp = service("StarterPlayer")
		if sp and not starter then
			for from, to in { CharacterWalkSpeed = "WalkSpeed", CharacterJumpPower = "JumpPower", CharacterJumpHeight = "JumpHeight", CharacterUseJumpPower = "UseJumpPower", CharacterMaxSlopeAngle = "MaxSlopeAngle" } do
				if sp.props[from] ~= nil then h.props[to] = sp.props[from] end
			end
		end
		h.player = player
	end
	local scripts = rt.childNamed(service("StarterPlayer") or player, "StarterCharacterScripts")
	for _, c in scripts and scripts.kids or {} do local k = rt.clone(c) if k then rt.setParent(k, m) end end
	rt.setParent(m, service("Workspace"))
	setRaw(player, "Character", m.ud)
	for _, from in { service("StarterPack"), rt.childNamed(player, "StarterGear") } do
		for _, c in from and from.kids or {} do local k = rt.clone(c) if k and bp then rt.setParent(k, bp) end end
	end
	rt.emit({ op = "spawned", id = m.id, player = player.id })
	fire(player, "CharacterAdded", m.ud)
	fire(player, "CharacterAppearanceLoaded", m.ud)
end
function rt.onDied(hum)
	local p = hum.player
	if not p then return end
	if read(service("Players"), "CharacterAutoLoads") == false then return end
	rt.spawn(nil, function()
		rt.wait(read(service("Players"), "RespawnTime") or 5)
		if not p.dead then rt.loadCharacter(p) end
	end)
end

-- Tools
events("Activated", "Deactivated", "Equipped", "Unequipped")
function rt.equip(char, tool)
	if not char or not tool then return end
	rt.unequip(char)
	rt.setParent(tool, char)
	local h, arm = rt.childNamed(tool, "Handle"), rt.childNamed(char, "Right Arm") or rt.childNamed(char, "RightHand")
	if h and arm then
		local grip = read(tool, "Grip") or CF.identity
		local c0 = CF.new(0, arm.name == "RightHand" and -0.1 or -1, 0) * CF.Angles(-math.pi / 2, 0, 0)
		local w = rt.make("Weld", "RightGrip", arm, { Part0 = arm.ud, Part1 = h.ud, C0 = c0, C1 = grip })
		setCF(h, cframe(arm) * c0 * grip:Inverse())
		tool.grip = w
	end
	fire(tool, "Equipped")
end
function rt.unequip(char)
	for _, c in table.clone(char and char.kids or {}) do
		if c.cls == "Tool" then
			if c.grip then rt.destroy(c.grip) c.grip = nil end
			fire(c, "Unequipped")
			for _, p in service("Players").kids do if p.props.Character == char.ud then local bp = rt.childNamed(p, "Backpack") rt.setParent(c, bp) end end
		end
	end
end
local TL = on(M, "Tool")
function TL.Activate(self) fire(get(self), "Activated") end
function TL.Deactivate(self) fire(get(self), "Deactivated") end

-- ------------------------------------------------------------------ remotes
events("OnServerEvent", "OnClientEvent", "Event")
local function send(d, ...) local a = table.pack(...) local o = {} for i = 1, a.n do o[i] = rt.encode(a[i]) end d.a = o d.n = a.n host.emit(d) end
local function serverOnly(self, name) if not rt.isServer then error(name .. " can only be called from the server", 3) end end
local function clientOnly(self, name) if rt.isServer then error(name .. " can only be called from the client", 3) end end
for _, cls in { "RemoteEvent", "UnreliableRemoteEvent" } do
	local RE = on(M, cls)
	function RE.FireServer(self, ...) clientOnly(self, "FireServer") rt.flush() send({ op = "remote", id = get(self).id, to = "server" }, ...) end
	function RE.FireClient(self, p, ...) serverOnly(self, "FireClient") if rt.typeof(p) ~= "Instance" or REC[p].cls ~= "Player" then error("FireClient: player argument must be a Player object", 2) end rt.flush() send({ op = "remote", id = get(self).id, to = REC[p].id }, ...) end
	function RE.FireAllClients(self, ...) serverOnly(self, "FireAllClients") rt.flush() send({ op = "remote", id = get(self).id, to = "all" }, ...) end
end
rt.calls = {}
local callId = 0
local RF, rfS, rfG = on(M, "RemoteFunction"), on(S, "RemoteFunction"), on(G, "RemoteFunction")
local function invoke(rec, to, ...)
	callId += 1
	local co = coroutine.running()
	rt.calls[callId] = co
	rt.flush()
	send({ op = "invoke", id = rec.id, to = to, call = callId }, ...)
	local r = table.pack(coroutine.yield())
	if r[1] == false then error(r[2], 3) end
	return table.unpack(r, 2, r.n)
end
function RF.InvokeServer(self, ...) clientOnly(self, "InvokeServer") return invoke(get(self), "server", ...) end
function RF.InvokeClient(self, p, ...) serverOnly(self, "InvokeClient") return invoke(get(self), get(p).id, ...) end
local function callback(name) return function(r, f) r.cb = r.cb or {} r.cb[name] = f if f then r.cbOwner = rt.currentScript() end end end
for _, n in { "OnServerInvoke", "OnClientInvoke" } do rfS[n] = callback(n) rfG[n] = function() error(n .. " is a callback member of RemoteFunction; you can only set the callback value, get is not available", 3) end end
on(S, "BindableFunction").OnInvoke = callback("OnInvoke")
on(M, "BindableFunction").Invoke = function(self, ...) local r = get(self) while not (r.cb and r.cb.OnInvoke) do rt.wait(0) end return r.cb.OnInvoke(...) end
on(M, "BindableEvent").Fire = function(self, ...) fire(get(self), "Event", ...) end

-- ------------------------------------------------------------------ RunService, tweens, debris, tags
events("Heartbeat", "Stepped", "RenderStepped", "PreSimulation", "PostSimulation", "PreRender", "PreAnimation", "Completed")
local RS = on(M, "RunService")
function RS.IsServer() return rt.isServer end
function RS.IsClient() return not rt.isServer end
function RS.IsStudio() return true end
function RS.IsRunning() return true end
function RS.IsRunMode() return false end
function RS.IsEdit() return false end
local bound = {}
function RS.BindToRenderStep(_, name, pri, fn) clientOnly(nil, "BindToRenderStep") table.insert(bound, { name = name, p = type(pri) == "number" and pri or pri.Value, fn = fn, owner = rt.currentScript() }) table.sort(bound, function(a, b) return a.p < b.p end) end
function RS.UnbindFromRenderStep(_, name) for i = #bound, 1, -1 do if bound[i].name == name then table.remove(bound, i) end end end

local tweens = {}
local ease = {
	Linear = function(t) return t end, Quad = function(t) return t * t end, Cubic = function(t) return t ^ 3 end, Quart = function(t) return t ^ 4 end, Quint = function(t) return t ^ 5 end,
	Sine = function(t) return 1 - math.cos(t * math.pi / 2) end, Exponential = function(t) return t == 0 and 0 or 2 ^ (10 * (t - 1)) end, Circular = function(t) return 1 - math.sqrt(math.max(0, 1 - t * t)) end,
	Back = function(t) return t * t * (2.70158 * t - 1.70158) end, Elastic = function(t) return (t == 0 or t == 1) and t or -(2 ^ (10 * (t - 1))) * math.sin((t - 1.075) * 2 * math.pi / 0.3) end,
	Bounce = function(t) t = 1 - t local r if t < 1 / 2.75 then r = 7.5625 * t * t elseif t < 2 / 2.75 then t -= 1.5 / 2.75 r = 7.5625 * t * t + 0.75 elseif t < 2.5 / 2.75 then t -= 2.25 / 2.75 r = 7.5625 * t * t + 0.9375 else t -= 2.625 / 2.75 r = 7.5625 * t * t + 0.984375 end return 1 - r end,
}
local function eased(style, dir, t)
	local f = ease[style.Name] or ease.Linear
	if dir.Name == "In" then return f(t) elseif dir.Name == "Out" then return 1 - f(1 - t) end
	return t < 0.5 and f(t * 2) / 2 or 1 - f((1 - t) * 2) / 2
end
local function mix(a, b, t)
	local k = rt.typeof(a)
	if k == "number" then return a + (b - a) * t elseif k == "Vector3" then return a + (b - a) * t elseif k == "boolean" then return if t >= 1 then b else a end
	if k == "UDim" then return T.UDim.new(a.Scale + (b.Scale - a.Scale) * t, a.Offset + (b.Offset - a.Offset) * t) end
	if k == "NumberRange" then return T.NumberRange.new(a.Min + (b.Min - a.Min) * t, a.Max + (b.Max - a.Max) * t) end
	return a:Lerp(b, t)
end
local TWEENABLE = { number = true, boolean = true, CFrame = true, Rect = true, Color3 = true, UDim = true, UDim2 = true, Vector2 = true, Vector3 = true }
local TS = on(M, "TweenService")
function TS.Create(_, inst, info, goals)
	local target = get(inst, 1, "Create")
	for k, v in goals do
		local cur = inst[k]
		if not TWEENABLE[rt.typeof(v)] or rt.typeof(cur) ~= rt.typeof(v) then error(string.format("TweenService:Create property named '%s' cannot be tweened due to type mismatch (property is a '%s', but given type is '%s')", k, rt.typeof(cur), rt.typeof(v)), 2) end
	end
	local tw = rt.create("Tween", "Tween")
	tw.tw = { target = target, info = info, goals = goals, t = 0 }
	return tw.ud
end
function TS.GetValue(_, a, style, dir) return eased(style, dir, a) end
on(G, "Tween").PlaybackState = function(r) return rt.Enum.PlaybackState[r.tw.state or "Begin"] end
on(G, "Tween").TweenInfo = function(r) return r.tw.info end
on(G, "Tween").Instance = function(r) return r.tw.target.ud end
local TW = on(M, "TweenBase")
function TW.Play(self)
	local r = get(self)
	local w = r.tw
	if w.state == "Playing" then return end
	if w.state ~= "Paused" then w.t, w.from = -w.info.DelayTime, {} for k in w.goals do w.from[k] = w.target.ud[k] end end
	w.state = "Playing"
	for i = #tweens, 1, -1 do -- a new tween takes over properties another one was moving
		local o = tweens[i]
		if o ~= r and o.tw.target == w.target then for k in w.goals do if o.tw.goals[k] ~= nil then o.tw.state = "Cancelled" table.remove(tweens, i) fire(o, "Completed", rt.Enum.PlaybackState.Cancelled) break end end end
	end
	if not table.find(tweens, r) then table.insert(tweens, r) end
end
function TW.Pause(self) local r = get(self) if r.tw.state == "Playing" then r.tw.state = "Paused" table.remove(tweens, table.find(tweens, r)) end end
function TW.Cancel(self) local r = get(self) local i = table.find(tweens, r) if i then table.remove(tweens, i) r.tw.state = "Cancelled" fire(r, "Completed", rt.Enum.PlaybackState.Cancelled) end end
local function stepTweens(dt)
	for _, r in table.clone(tweens) do
		local w = r.tw
		w.t += dt
		if w.target.dead then table.remove(tweens, table.find(tweens, r)) continue end
		if w.t < 0 then continue end
		local d = math.max(w.info.Time, 1e-6)
		local leg = w.info.Reverses and 2 * d or d
		local loops = w.info.RepeatCount < 0 and math.huge or w.info.RepeatCount + 1
		local done = w.t >= leg * loops
		local p = done and (w.info.Reverses and 0 or 1) or (w.t % leg) / d
		if p > 1 then p = 2 - p end
		local a = eased(w.info.EasingStyle, w.info.EasingDirection, p)
		for k, goal in w.goals do w.target.ud[k] = mix(w.from[k], goal, a) end
		if done then
			w.state = "Completed"
			local i = table.find(tweens, r)
			if i then table.remove(tweens, i) end
			fire(r, "Completed", rt.Enum.PlaybackState.Completed)
		end
	end
end
on(M, "Debris").AddItem = function(_, inst, t) local r = get(inst) task.delay(t or 10, function() rt.destroy(r) end) end

events("InstanceAdded", "InstanceRemoved")
local CS = on(M, "CollectionService")
local tagIn, tagOut = {}, {}
function CS.GetTagged(_, tag) local o = {} rt.eachDown(rt.game, function(d) if d.tags[tag] then table.insert(o, d.ud) end end) return o end
function CS.HasTag(_, i, tag) return get(i).tags[tag] == true end
function CS.AddTag(_, i, tag) M.Instance.AddTag(i, tag) end
function CS.RemoveTag(_, i, tag) M.Instance.RemoveTag(i, tag) end
function CS.GetTags(_, i) return M.Instance.GetTags(i) end
function CS.GetAllTags() local s, o = {}, {} rt.eachDown(rt.game, function(d) for t in d.tags do if not s[t] then s[t] = true table.insert(o, t) end end end) return o end
function CS.GetInstanceAddedSignal(_, tag) tagIn[tag] = tagIn[tag] or rt.signal("InstanceAdded") return tagIn[tag] end
function CS.GetInstanceRemovedSignal(_, tag) tagOut[tag] = tagOut[tag] or rt.signal("InstanceRemoved") return tagOut[tag] end
table.insert(rt.tagHooks, function(rec, tag, added) if rt.game and rt.inGame(rec) then local s = (added and tagIn or tagOut)[tag] if s then rt.fire(s, rec.ud) end end end)
table.insert(rt.added, function(rec) for t in rec.tags do if tagIn[t] then rt.fire(tagIn[t], rec.ud) end end end)
table.insert(rt.removing, function(rec) for t in rec.tags do if tagOut[t] then rt.fire(tagOut[t], rec.ud) end end end)

-- ------------------------------------------------------------------ input and GUI (client)
events("InputBegan", "InputChanged", "InputEnded", "JumpRequest", "TouchTap", "TouchStarted", "TouchEnded", "TouchMoved", "WindowFocused", "LastInputTypeChanged")
local UIS, uisG = on(M, "UserInputService"), on(G, "UserInputService")
rt.keys, rt.mousePos, rt.buttons = {}, { 0, 0 }, {}
function UIS.IsKeyDown(_, k) return rt.keys[k.Name] == true end
function UIS.GetKeysPressed() return {} end
function UIS.IsMouseButtonPressed(_, b) return rt.buttons[b.Name] == true end
function UIS.GetMouseLocation() return T.Vector2.new(rt.mousePos[1], rt.mousePos[2]) end
function UIS.GetMouseDelta() return T.Vector2.new(0, 0) end
function UIS.GetFocusedTextBox() return nil end
function UIS.GetLastInputType() return rt.Enum.UserInputType[rt.touch and "Touch" or "MouseMovement"] end
function UIS.GetConnectedGamepads() return {} end
function UIS.GetGamepadConnected() return false end
function uisG.TouchEnabled() return rt.touch == true end
function uisG.KeyboardEnabled() return not rt.touch end
function uisG.MouseEnabled() return not rt.touch end
function uisG.GamepadEnabled() return false end
function uisG.VREnabled() return false end
local actions = {}
local CAS = on(M, "ContextActionService")
function CAS.BindAction(_, name, fn, button, ...) actions[name] = { fn = fn, inputs = { ... }, owner = rt.currentScript() } rt.emit({ op = "action", name = name, on = true, button = button == true }) end
function CAS.BindActionAtPriority(self, name, fn, button, _, ...) CAS.BindAction(self, name, fn, button, ...) end
function CAS.UnbindAction(_, name) actions[name] = nil rt.emit({ op = "action", name = name, on = false }) end
function CAS.SetTitle(_, name, t) rt.emit({ op = "action", name = name, on = true, title = t }) end
function CAS.SetPosition() end
function CAS.SetImage() end
function CAS.GetButton() return nil end
local function input(d)
	local i = rt.create("InputObject", "InputObject")
	i.props.KeyCode = rt.Enum.KeyCode[d.key or "Unknown"]
	i.props.UserInputType = rt.Enum.UserInputType[d.type]
	i.props.UserInputState = rt.Enum.UserInputState[d.state]
	i.props.Position = vec(d.x or 0, d.y or 0, 0)
	return i
end
function rt.input(d)
	if d.x then rt.mousePos = { d.x, d.y } end
	if d.type == "Keyboard" then rt.keys[d.key] = d.state == "Begin" or nil elseif d.state ~= "Change" then rt.buttons[d.type] = d.state == "Begin" or nil end
	local i = input(d)
	local sunk = d.gui == true
	if not sunk and d.state ~= "Change" then
		for name, a in table.clone(actions) do
			for _, k in a.inputs do
				if (k.EnumType.__name == "KeyCode" and k.Name == d.key and d.type == "Keyboard") or (k.EnumType.__name == "UserInputType" and k.Name == d.type) then
					rt.spawn(a.owner, a.fn, name, i.props.UserInputState, i.ud)
					sunk = true
				end
			end
		end
	end
	local u = rt.service("UserInputService")
	fire(u, d.state == "Begin" and "InputBegan" or d.state == "End" and "InputEnded" or "InputChanged", i.ud, sunk)
	local m = rt.mouseRec
	if m and not sunk then
		if d.type == "MouseButton1" or d.type == "Touch" then
			if d.state == "Begin" then fire(m, "Button1Down") elseif d.state == "End" then fire(m, "Button1Up") end
			local ch = rt.localPlayer and rt.localPlayer.props.Character
			if ch and d.state ~= "Change" then for _, c in REC[ch].kids do if c.cls == "Tool" then
				fire(c, d.state == "Begin" and "Activated" or "Deactivated")
				rt.emit({ op = "tool", id = c.id, k = d.state == "Begin" and "Activated" or "Deactivated" })
			end end end
		elseif d.type == "MouseMovement" then fire(m, "Move") end
		if d.type == "Keyboard" and #(d.key or "") == 1 then fire(m, d.state == "Begin" and "KeyDown" or "KeyUp", string.lower(d.key)) end
	end
end
function rt.runAction(name, state) local a = actions[name] if a then rt.spawn(a.owner, a.fn, name, rt.Enum.UserInputState[state], input({ type = "Touch", state = state }).ud) end end
events("Button1Down", "Button1Up", "Button2Down", "Button2Up", "Move", "KeyDown", "KeyUp", "WheelForward", "WheelBackward")
function rt.mouse() rt.mouseRec = rt.mouseRec or rt.create("PlayerMouse", "Mouse") return rt.mouseRec.ud end
local mG = on(G, "Mouse")
local function mouseHit() return host.sync("mouse", { x = rt.mousePos[1], y = rt.mousePos[2] }) end
function mG.X() return rt.mousePos[1] end
function mG.Y() return rt.mousePos[2] end
function mG.Hit() local h = mouseHit() return CF.new(h.p[1], h.p[2], h.p[3]) end
function mG.Target() local h = mouseHit() local r = h.id and BYID[h.id] return r and r.ud end
function mG.UnitRay() local h = mouseHit() return T.Ray.new(vec(h.o[1], h.o[2], h.o[3]), vec(h.d[1], h.d[2], h.d[3])) end
function mG.Origin() local h = mouseHit() return CF.new(h.o[1], h.o[2], h.o[3]) end
function mG.ViewSizeX() return host.sync("view", {})[1] end
function mG.ViewSizeY() return host.sync("view", {})[2] end
local CM, cmG = on(M, "Camera"), on(G, "Camera")
function cmG.ViewportSize() local v = host.sync("view", {}) return T.Vector2.new(v[1], v[2]) end
function cmG.CFrame(r) return r.live or read(r, "CFrame") or CF.identity end
on(S, "Camera").CFrame = function(r, v) r.live = v setRaw(r, "CFrame", v) end
local function camRay(x, y) local h = host.sync("mouse", { x = x, y = y }) return T.Ray.new(vec(h.o[1], h.o[2], h.o[3]), vec(h.d[1], h.d[2], h.d[3])) end
function CM.ScreenPointToRay(_, x, y) return camRay(x, y) end
function CM.ViewportPointToRay(_, x, y) return camRay(x, y) end
local function project(_, p) local r = host.sync("project", { p.X, p.Y, p.Z }) return vec(r[1], r[2], r[3]), r[4] end
CM.WorldToScreenPoint, CM.WorldToViewportPoint = project, project

events("MouseButton1Click", "MouseButton1Down", "MouseButton1Up", "MouseButton2Click", "MouseEnter", "MouseLeave", "FocusLost", "Focused", "MouseClick", "MouseHoverEnter", "MouseHoverLeave", "RightMouseClick",
	"Triggered", "TriggerEnded", "PromptShown", "PromptHidden", "PromptButtonHoldBegan", "PromptButtonHoldEnded", "PromptTriggered")
local goG = on(G, "GuiBase2d")
local function rect(r) return host.sync("gui", r.id) end
function goG.AbsoluteSize(r) local x = rect(r) return T.Vector2.new(x[3], x[4]) end
function goG.AbsolutePosition(r) local x = rect(r) return T.Vector2.new(x[1], x[2]) end
function goG.AbsoluteRotation(r) return read(r, "Rotation") or 0 end
on(G, "TextLabel").TextBounds = function(r) return T.Vector2.new(#(read(r, "Text") or "") * (read(r, "TextSize") or 14) * 0.5, read(r, "TextSize") or 14) end
on(G, "UIListLayout").AbsoluteContentSize = function(r) local x = rect(r) return T.Vector2.new(x[3], x[4]) end
on(G, "UIGridLayout").AbsoluteContentSize = on(G, "UIListLayout").AbsoluteContentSize
local GO = on(M, "GuiObject")
local function tw(props) return function(self, ...) local v = { ... } local goals, i = {}, 1 for _, p in props do goals[p] = v[i] i += 1 end
	local dir, style, t = v[i], v[i + 1], v[i + 2]
	TW.Play(TS.Create(nil, self, T.TweenInfo.new(t or 1, style or rt.Enum.EasingStyle.Quad, dir or rt.Enum.EasingDirection.Out), goals)) return true end end
GO.TweenPosition, GO.TweenSize, GO.TweenSizeAndPosition = tw({ "Position" }), tw({ "Size" }), tw({ "Size", "Position" })
on(M, "TextBox").CaptureFocus = function(self) rt.emit({ op = "focus", id = get(self).id }) end
on(M, "TextBox").ReleaseFocus = function(self) rt.emit({ op = "blur", id = get(self).id }) end
local SG = on(M, "StarterGui")
function SG.SetCore(_, k, v) if k == "SendNotification" then rt.emit({ op = "notify", title = v.Title or "", text = v.Text or "", t = v.Duration or 5 }) end end
function SG.GetCore() return nil end
function SG.SetCoreGuiEnabled() end
function SG.GetCoreGuiEnabled() return true end

-- ------------------------------------------------------------------ data, http, physics groups, sound, lighting, paths
local HS = on(M, "HttpService")
function HS.JSONEncode(_, v)
	local function plain(x, d)
		if d > 40 then error("tables cannot be cyclic", 0) end
		if type(x) ~= "table" then return x end
		if rt.typeof(x) ~= "table" then return nil end
		local o = {}
		for k, y in x do o[k] = plain(y, d + 1) end
		return o
	end
	return host.jsonencode(plain(v, 0))
end
function HS.JSONDecode(_, s) if type(s) ~= "string" then error("Argument 1 missing or nil", 2) end return host.jsondecode(s) end
function HS.GenerateGUID(_, wrap) local g = string.gsub("xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx", "[xy]", function(c) return string.format("%X", c == "x" and math.random(0, 15) or math.random(8, 11)) end) return wrap == false and g or "{" .. g .. "}" end
function HS.UrlEncode(_, s) return (string.gsub(s, "[^%w%-_%.~]", function(c) return string.format("%%%02X", string.byte(c)) end)) end
local function noHttp() error("Http requests are not enabled. Enable via game settings", 2) end
HS.GetAsync, HS.PostAsync, HS.RequestAsync = noHttp, noHttp, noHttp

-- Saved in the browser for this project only. Values pass through JSON, so unsupported ones fail here as they do in Roblox.
local function storable(v, at, d)
	local t = rt.typeof(v)
	if t == "nil" or t == "string" or t == "boolean" then return end
	if t == "number" then if v ~= v or math.abs(v) == math.huge then error("104: Cannot store " .. at .. " in data store. Data stores can only accept valid UTF-8 characters.", 0) end return end
	if t == "table" and d < 40 then for k, x in v do storable(x, at .. "." .. tostring(k), d + 1) end return end
	error("104: Cannot store " .. t .. " in data store. Data stores can only accept valid UTF-8 characters.", 0)
end
local function store(rec, op, key, v)
	if type(key) == "number" then key = tostring(key) end
	if key ~= nil and (type(key) ~= "string" or key == "" or #key > 50) then error("102: Key name exceeds the 50 character limit or is empty.", 3) end
	rt.wait(0)
	return host.sync("store", { op = op, name = rec.store, key = key, v = v })
end
local DS = on(M, "DataStoreService")
local function openStore(name, scope, ordered)
	if not rt.isServer then error("DataStore can't be accessed from client", 3) end
	if type(name) ~= "string" or name == "" then error("DataStore name can't be empty string", 3) end
	rt.once("ds", "Data stores in the preview are saved in this browser, not on Roblox.")
	local r = rt.create(ordered and "OrderedDataStore" or "DataStore", name)
	r.store = (ordered and "o/" or "") .. name .. "/" .. (scope or "global")
	return r.ud
end
function DS.GetDataStore(_, name, scope) return openStore(name, scope) end
function DS.GetGlobalDataStore() return openStore("GlobalDataStore") end
function DS.GetOrderedDataStore(_, name, scope) return openStore(name, scope, true) end
function DS.GetRequestBudgetForRequestType() return 100 end
local GDS = on(M, "GlobalDataStore")
function GDS.GetAsync(self, key) return store(get(self), "get", key).v end
function GDS.SetAsync(self, key, v) storable(v, tostring(key), 0) store(get(self), "set", key, v) return "1" end
function GDS.RemoveAsync(self, key) local old = store(get(self), "get", key).v store(get(self), "remove", key) return old end
function GDS.IncrementAsync(self, key, d) local n = (store(get(self), "get", key).v or 0) + (d or 1) store(get(self), "set", key, n) return n end
function GDS.UpdateAsync(self, key, fn)
	local nv = fn(store(get(self), "get", key).v)
	if nv ~= nil then storable(nv, tostring(key), 0) store(get(self), "set", key, nv) end
	return nv
end
on(M, "OrderedDataStore").GetSortedAsync = function(self, ascending, size)
	local list = store(get(self), "sorted", nil, { asc = ascending, n = size }).v
	local pages = rt.create("DataStorePages", "Pages")
	pages.page = list or {}
	return pages.ud
end
on(M, "Pages").GetCurrentPage = function(self) return get(self).page end
on(M, "Pages").AdvanceToNextPageAsync = function() end
on(G, "Pages").IsFinished = function() return true end
on(M, "DataModel").BindToClose = function(_, fn) table.insert(rt.closers, { fn = fn, owner = rt.currentScript() }) end
rt.closers = {}

local PH = on(M, "PhysicsService")
function PH.RegisterCollisionGroup(_, n) rt.emit({ op = "group", k = "add", a = n }) end
PH.CreateCollisionGroup = PH.RegisterCollisionGroup
function PH.CollisionGroupSetCollidable(_, a, b, v) rt.emit({ op = "group", k = "set", a = a, b = b, v = v }) end
function PH.CollisionGroupsAreCollidable(_, a, b) return host.sync("group", { a, b }) end
function PH.IsCollisionGroupRegistered(_, a) return host.sync("groupKnown", a) end
function PH.SetPartCollisionGroup(_, p, n) p.CollisionGroup = n end

local SO = on(M, "Sound")
local function sound(self, k) local r = get(self) r.playing = k == "play" rt.emit({ op = "sound", id = r.id, k = k, v = read(r, "SoundId") or "" }) end
function SO.Play(self) sound(self, "play") end
function SO.Stop(self) sound(self, "stop") end
function SO.Pause(self) sound(self, "stop") end
function SO.Resume(self) sound(self, "play") end
on(G, "Sound").IsPlaying = function(r) return r.playing == true end
on(G, "Sound").IsLoaded = function() return true end
on(G, "Sound").TimeLength = function() return 0 end
on(M, "SoundService").PlayLocalSound = function(_, s) SO.Play(s) end
local LI = on(M, "Lighting")
function LI.GetMinutesAfterMidnight(self) return (read(get(self), "ClockTime") or 14) * 60 end
function LI.SetMinutesAfterMidnight(self, m) self.ClockTime = (m / 60) % 24 end
on(S, "Lighting").ClockTime = function(r, v) setRaw(r, "ClockTime", v % 24) end
on(S, "Lighting").TimeOfDay = function(r, v) local h, m, s = string.match(v, "(%d+):?(%d*):?(%d*)") setRaw(r, "ClockTime", (tonumber(h) or 0) + (tonumber(m) or 0) / 60 + (tonumber(s) or 0) / 3600) end
on(G, "Lighting").TimeOfDay = function(r) local t = read(r, "ClockTime") or 14 return string.format("%02d:%02d:%02d", t // 1, (t * 60 // 1) % 60, (t * 3600 // 1) % 60) end

events("Blocked")
local PF = on(M, "PathfindingService")
function PF.CreatePath(_, p) local r = rt.create("Path", "Path") r.agent = p or {} r.points = {} return r.ud end
local PT = on(M, "Path")
function PT.ComputeAsync(self, a, b)
	local r = get(self)
	rt.wait(0)
	local res = ask("path", { a = { a.X, a.Y, a.Z }, b = { b.X, b.Y, b.Z }, radius = r.agent.AgentRadius or 2, height = r.agent.AgentHeight or 5, jump = r.agent.AgentCanJump ~= false })
	r.points = {}
	for i, p in res.points or {} do r.points[i] = T.PathWaypoint.new(vec(p[1], p[2], p[3]), p[4] and rt.Enum.PathWaypointAction.Jump or rt.Enum.PathWaypointAction.Walk) end
	r.status = #r.points > 0 and "Success" or "NoPath"
end
function PT.GetWaypoints(self) return get(self).points end
on(G, "Path").Status = function(r) return rt.Enum.PathStatus[r.status or "NoPath"] end

local ST = on(M, "ServiceProvider")
function ST.GetService(_, name)
	local s = rt.service(name)
	if s then return s.ud end
	local i = type(name) == "string" and rt.classInfo(name)
	if not i or not host.sync("isService", name) then error("'" .. tostring(name) .. "' is not a valid Service name", 2) end
	local r = rt.create(name, name)
	r.localOnly = true
	r.parent = rt.game
	table.insert(rt.game.kids, r)
	return r.ud
end
ST.getService, ST.FindService = ST.GetService, function(_, n) local s = rt.service(n) return s and s.ud end
function rt.service(cls) for _, c in rt.game.kids do if c.cls == cls then return c end end return nil end
local dmG = on(G, "DataModel")
function dmG.Workspace() return rt.service("Workspace").ud end
dmG.workspace = dmG.Workspace
function dmG.PlaceId() return 0 end
function dmG.GameId() return 0 end
function dmG.JobId() return "" end
function dmG.CreatorId() return 0 end
function dmG.PlaceVersion() return 0 end
function dmG.PrivateServerId() return "" end
local DM = on(M, "DataModel")
function DM.IsLoaded() return true end
function DM.GetObjects() error("game:GetObjects() needs Roblox's asset servers and is not emulated in StudioR's preview", 2) end
events("Loaded", "Close")
local MP = on(M, "MarketplaceService")
local function noShop(name) return function() rt.once("shop", "Purchases need Roblox. In the preview, nobody owns anything and every purchase prompt is declined.") return false end end
for _, n in { "UserOwnsGamePassAsync", "PlayerOwnsAsset", "PlayerOwnsAssetAsync", "UserOwnsBadgeAsync" } do MP[n] = noShop(n) end
for _, n in { "PromptPurchase", "PromptGamePassPurchase", "PromptProductPurchase", "PromptPremiumPurchase" } do MP[n] = noShop(n) end
on(S, "MarketplaceService").ProcessReceipt = function() end
events("PromptGamePassPurchaseFinished", "PromptPurchaseFinished", "PromptProductPurchaseFinished")
on(M, "BadgeService").UserHasBadgeAsync = noShop("badge")
on(M, "BadgeService").AwardBadge = noShop("badge")
on(M, "Teams").GetTeams = function(self) return M.Instance.GetChildren(self) end
on(M, "Team").GetPlayers = function(self) local o = {} for _, p in PS.GetPlayers(rt.service("Players").ud) do if p.Team == self then table.insert(o, p) end end return o end
plS.Team = function(r, v) setRaw(r, "Team", v) if v then setRaw(r, "TeamColor", v.TeamColor) setRaw(r, "Neutral", false) end end
on(M, "ContentProvider").PreloadAsync = function() end
events("OnIncomingMessage", "MessageReceived", "SendingMessage")
on(M, "BadgeService").UserHasBadge = noShop("badge")
on(M, "BadgeService").AwardBadgeAsync = noShop("badge")
for _, n in { "GetProductInfo", "GetProductInfoAsync" } do MP[n] = function(_, id) rt.once("product", "Product details live on Roblox. The preview answers with a stand-in.") return { AssetId = id, ProductId = id, Name = "Product " .. tostring(id), Description = "", PriceInRobux = 0, IsForSale = false } end end
on(M, "GuiService").GetGuiInset = function() return T.Vector2.new(0, 58), T.Vector2.new(0, 0) end
on(M, "GuiService").IsTenFootInterface = function() return false end
for _, n in { "Teleport", "TeleportAsync", "TeleportToPlaceInstance", "TeleportPartyAsync", "TeleportToPrivateServer", "TeleportToSpawnByName" } do on(M, "TeleportService")[n] = function() rt.once("tp", "Teleports move players between places on Roblox. The preview stays where it is.") end end
-- One server, so a message reaches this server's own subscribers, as it does on Roblox.
local topics = {}
on(M, "MessagingService").PublishAsync = function(_, topic, v) for _, sub in table.clone(topics[topic] or {}) do rt.spawn(sub.owner, sub.fn, { Data = v, Sent = os.time() }) end end
on(M, "MessagingService").SubscribeAsync = function(_, topic, fn)
	local sub = { fn = fn, owner = rt.currentScript() }
	topics[topic] = topics[topic] or {}
	table.insert(topics[topic], sub)
	return { Connected = true, Disconnect = function(c) c.Connected = false local i = table.find(topics[topic], sub) if i then table.remove(topics[topic], i) end end }
end
-- An explosion reports every part in reach, pushes loose ones and kills characters close enough to come apart.
events("Hit")
table.insert(rt.added, function(r)
	if r.cls ~= "Explosion" or r.blown then return end
	r.blown = true
	if not rt.isServer then return end
	rt.spawn(nil, function()
		rt.wait(0)
		local at, reach, push, joints = read(r, "Position"), read(r, "BlastRadius"), read(r, "BlastPressure"), read(r, "DestroyJointRadiusPercent")
		local struck = {}
		for _, ud in WS.GetPartBoundsInRadius(nil, at, reach) do
			local part = REC[ud]
			local away = (cframe(part).Position - at).Magnitude
			fire(r, "Hit", ud, away)
			local model = part.parent
			local h = model and rt.humanoidOf(model)
			if h then if joints > 0 and away <= reach * joints then struck[h] = true end
			elseif read(part, "Anchored") ~= true and push > 0 then
				local out = away > 0.01 and (cframe(part).Position - at).Unit or vec(0, 1, 0)
				BP.ApplyImpulse(ud, (out + vec(0, 0.4, 0)) * math.min(push / 500000, 4) * 60 * BP.GetMass(ud) * (1 - away / (reach * 1.3)))
			end
		end
		for h in struck do
			local safe = false
			for _, c in h.parent.kids do if c.cls == "ForceField" then safe = true end end
			if not safe then rt.setHealth(h, 0) end
		end
		rt.wait(1)
		if r.parent then rt.destroy(r) end
	end)
end)

-- ------------------------------------------------------------------ one frame
function rt.step(dt)
	rt.now += dt
	if not rt.isServer then
		for _, b in table.clone(bound) do rt.spawn(b.owner, b.fn, dt) end
		local r = rt.service("RunService")
		fire(r, "RenderStepped", dt)
		fire(r, "PreRender", dt)
	end
	local r = rt.service("RunService")
	fire(r, "PreAnimation", dt)
	rt.stepTracks(dt)
	fire(r, "Stepped", rt.now, dt)
	fire(r, "PreSimulation", dt)
	stepTweens(dt)
	runTimers()
	fire(r, "PostSimulation", dt)
	fire(r, "Heartbeat", dt)
	runDeferred()
end
