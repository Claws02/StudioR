--!strict
-- Turns items into better ones. The server checks every request, so a changed client cannot craft for free.
local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("Config"))
local PlayerData = require(script.Parent:WaitForChild("PlayerData"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes")

local Crafting = {}
local lastCraft: { [Player]: number } = {}

local function nearFire(player: Player): boolean
	local character = player.Character
	if not character then
		return false
	end
	local here = character:GetPivot().Position
	for _, fire in CollectionService:GetTagged("Campfire") do
		local at = (fire :: PVInstance):GetPivot().Position
		if (at - here).Magnitude < 18 then
			return true
		end
	end
	return false
end

local function placeCampfire(player: Player)
	local character = player.Character
	if not character then
		return
	end
	local spot = character:GetPivot() * CFrame.new(0, 0, -6)
	local params = RaycastParams.new()
	params.FilterDescendantsInstances = { character }
	local hit = workspace:Raycast(spot.Position + Vector3.new(0, 6, 0), Vector3.new(0, -30, 0), params)
	local base = Instance.new("Part")
	base.Name = "Campfire"
	base.Shape = Enum.PartType.Cylinder
	base.Size = Vector3.new(0.8, 4, 4)
	base.CFrame = CFrame.new(if hit then hit.Position + Vector3.new(0, 0.4, 0) else spot.Position) * CFrame.Angles(0, 0, math.rad(90))
	base.Anchored = true
	base.Color = Color3.fromRGB(70, 60, 55)
	base.Material = Enum.Material.Cobblestone
	local fire = Instance.new("Fire")
	fire.Size = 7
	fire.Parent = base
	local light = Instance.new("PointLight")
	light.Color = Color3.fromRGB(255, 170, 90)
	light.Range = 26
	light.Brightness = 2
	light.Parent = base
	base.Parent = workspace
	CollectionService:AddTag(base, "Campfire")
end

local function giveTool(player: Player, name: string)
	local made = ReplicatedStorage:FindFirstChild("Tools") and ReplicatedStorage.Tools:FindFirstChild(name)
	local backpack = player:FindFirstChildOfClass("Backpack")
	if made and backpack and not backpack:FindFirstChild(name) and not (player.Character and player.Character:FindFirstChild(name)) then
		made:Clone().Parent = backpack
	end
end

function Crafting.craft(player: Player, name: any): (boolean, string)
	local recipe = type(name) == "string" and Config.Recipes[name]
	if not recipe then
		return false, "Unknown recipe"
	end
	if os.clock() - (lastCraft[player] or 0) < 0.3 then
		return false, "Slow down"
	end
	lastCraft[player] = os.clock()
	local profile = PlayerData.get(player)
	if not profile or profile.level < (recipe.level or 1) then
		return false, `Needs level {recipe.level}`
	end
	if recipe.fire and not nearFire(player) then
		return false, "Stand next to a campfire"
	end
	if not PlayerData.take(player, recipe.cost) then
		return false, "Not enough materials"
	end
	if recipe.place == "Campfire" then
		placeCampfire(player)
	else
		PlayerData.give(player, name, 1)
	end
	if recipe.tool then
		giveTool(player, name)
	end
	PlayerData.addXp(player, recipe.xp or 5)
	return true, `Made {name}`
end

function Crafting.start()
	Remotes.Craft.OnServerInvoke = Crafting.craft
	-- Tools a player already owns come back each time they respawn.
	game:GetService("Players").PlayerAdded:Connect(function(player)
		player.CharacterAdded:Connect(function()
			task.wait(0.5)
			for name, recipe in Config.Recipes do
				if recipe.tool and PlayerData.count(player, name) > 0 then
					giveTool(player, name)
				end
			end
		end)
	end)
	game:GetService("Players").PlayerRemoving:Connect(function(player)
		lastCraft[player] = nil
	end)
end

return Crafting
