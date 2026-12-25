--!strict
-- Hostile creatures: they wander near their camp, chase players they notice, and come back stronger at night.
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

local Config = require(ReplicatedStorage:WaitForChild("Config"))
local PlayerData = require(script.Parent:WaitForChild("PlayerData"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes")

local Enemies = {}
local settings = Config.Enemy

local function nearFire(position: Vector3): boolean
	for _, fire in CollectionService:GetTagged("Campfire") do
		local at = (fire :: PVInstance):GetPivot().Position
		if (at - position).Magnitude < settings.fireRadius then
			return true
		end
	end
	return false
end

local function nearestPlayer(position: Vector3): (Model?, number)
	local best: Model?, distance = nil, settings.sight
	for _, player in Players:GetPlayers() do
		local character = player.Character
		local humanoid = character and character:FindFirstChildOfClass("Humanoid")
		if character and humanoid and humanoid.Health > 0 then
			local away = (character:GetPivot().Position - position).Magnitude
			if away < distance then
				best, distance = character, away
			end
		end
	end
	return best, distance
end

local function think(enemy: Model, home: Vector3)
	local humanoid = enemy:FindFirstChildOfClass("Humanoid") :: Humanoid
	local root = enemy:FindFirstChild("HumanoidRootPart") :: BasePart
	local random = Random.new()
	local nextHit, nextWander = 0, 0
	while enemy.Parent and humanoid.Health > 0 do
		local here = root.Position
		local target, away = nearestPlayer(here)
		if nearFire(here) then
			humanoid.WalkSpeed = settings.speed
			humanoid:MoveTo(home)
		elseif target then
			humanoid.WalkSpeed = settings.speed * (if workspace:GetAttribute("Night") then 1.3 else 1)
			humanoid:MoveTo(target:GetPivot().Position)
			if away < settings.reach and os.clock() > nextHit then
				nextHit = os.clock() + settings.cooldown
				local victim = target:FindFirstChildOfClass("Humanoid")
				if victim then
					victim:TakeDamage(settings.damage)
				end
			end
		elseif os.clock() > nextWander then
			nextWander = os.clock() + random:NextNumber(3, 7)
			humanoid.WalkSpeed = settings.speed * 0.45
			humanoid:MoveTo(home + Vector3.new(random:NextNumber(-22, 22), 0, random:NextNumber(-22, 22)))
		end
		task.wait(0.2)
	end
end

function Enemies.hurt(player: Player, enemy: Model, damage: number)
	local humanoid = enemy:FindFirstChildOfClass("Humanoid")
	if not humanoid or humanoid.Health <= 0 then
		return
	end
	humanoid:TakeDamage(damage)
	if humanoid.Health <= 0 then
		PlayerData.addXp(player, settings.xp)
		PlayerData.give(player, settings.drop, 1)
		Remotes.Notify:FireClient(player, `Defeated a {enemy.Name}: +1 {settings.drop}`)
	end
end

local function spawnAt(marker: BasePart)
	local template = ServerStorage:WaitForChild("EnemyTemplate")
	while marker.Parent do
		local enemy = template:Clone()
		enemy.Name = settings.name
		enemy:PivotTo(CFrame.new(marker.Position + Vector3.new(0, 4, 0)))
		enemy.Parent = workspace
		CollectionService:AddTag(enemy, "Enemy")
		local humanoid = enemy:FindFirstChildOfClass("Humanoid")
		if humanoid then
			humanoid.MaxHealth = settings.health
			humanoid.Health = settings.health
		end
		think(enemy, marker.Position)
		task.wait(3)
		enemy:Destroy()
		task.wait(settings.respawn)
	end
end

function Enemies.start()
	for _, marker in CollectionService:GetTagged("EnemySpawn") do
		task.spawn(spawnAt, marker :: BasePart)
	end
	-- Swinging any tool with a Damage attribute hits enemies in front of the player.
	local function watch(character: Model, player: Player)
		character.ChildAdded:Connect(function(tool)
			if not tool:IsA("Tool") then
				return
			end
			local damage = tool:GetAttribute("Damage")
			if not damage or tool:GetAttribute("Ready") then
				return
			end
			tool:SetAttribute("Ready", true)
			local last = 0
			tool.Activated:Connect(function()
				if os.clock() - last < 0.5 or tool.Parent ~= player.Character then
					return
				end
				last = os.clock()
				local at = character:GetPivot()
				for _, found in CollectionService:GetTagged("Enemy") do
					local enemy = found :: Model
					local offset = enemy:GetPivot().Position - at.Position
					if offset.Magnitude < 9 and (offset.Magnitude < 4 or offset.Unit:Dot(at.LookVector) > 0.3) then
						Enemies.hurt(player, enemy, damage)
					end
				end
			end)
		end)
	end
	Players.PlayerAdded:Connect(function(player)
		player.CharacterAdded:Connect(function(character)
			watch(character, player)
		end)
	end)
end

return Enemies
