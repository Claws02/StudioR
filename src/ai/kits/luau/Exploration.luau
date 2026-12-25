--!strict
-- Places worth finding, and chests with a reward the first time each player opens them.
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("Config"))
local PlayerData = require(script.Parent:WaitForChild("PlayerData"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes")

local Exploration = {}

local function chest(model: Instance)
	local home = if model:IsA("Model") then model.PrimaryPart else model
	if not home then
		return
	end
	local id = "chest:" .. tostring(model:GetAttribute("Place") or model.Name)
	local prompt = Instance.new("ProximityPrompt")
	prompt.ActionText = "Open"
	prompt.ObjectText = "Chest"
	prompt.HoldDuration = 0.6
	prompt.RequiresLineOfSight = false
	prompt.Parent = home
	prompt.Triggered:Connect(function(player)
		local profile = PlayerData.get(player)
		if not profile then
			return
		end
		if profile.found[id] then
			Remotes.Notify:FireClient(player, "You already emptied this chest")
			return
		end
		profile.found[id] = true
		for item, amount in Config.ChestReward do
			PlayerData.give(player, item, amount)
		end
		PlayerData.addXp(player, 40)
		Remotes.Notify:FireClient(player, "Treasure!")
	end)
end

function Exploration.start()
	for _, model in CollectionService:GetTagged("Chest") do
		chest(model)
	end
	task.spawn(function()
		while true do
			task.wait(1)
			for _, player in Players:GetPlayers() do
				local profile, character = PlayerData.get(player), player.Character
				if profile and character then
					for _, place in CollectionService:GetTagged("Landmark") do
						local name = place:GetAttribute("Place") or place.Name
						if not profile.found[name] and (character:GetPivot().Position - (place :: BasePart).Position).Magnitude < 28 then
							profile.found[name] = true
							PlayerData.addXp(player, 25)
							Remotes.Notify:FireClient(player, `Discovered {name}`)
						end
					end
				end
			end
		end
	end)
end

return Exploration
