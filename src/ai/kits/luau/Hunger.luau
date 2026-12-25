--!strict
-- Hunger falls over time. An empty stomach hurts, and food fills it again.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("Config"))
local PlayerData = require(script.Parent:WaitForChild("PlayerData"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes")

local Hunger = {}

function Hunger.eat(player: Player, item: any)
	local food = type(item) == "string" and Config.Food[item]
	if food and PlayerData.take(player, { [item] = 1 }) then
		player:SetAttribute("Hunger", math.min(100, (player:GetAttribute("Hunger") or 0) + food))
		Remotes.Notify:FireClient(player, `Ate {item}`)
	end
end

local function watch(player: Player)
	player:SetAttribute("Hunger", 100)
	player.CharacterAdded:Connect(function()
		player:SetAttribute("Hunger", math.max(player:GetAttribute("Hunger") or 100, 50))
	end)
end

function Hunger.start()
	Players.PlayerAdded:Connect(watch)
	for _, player in Players:GetPlayers() do
		watch(player)
	end
	Remotes.UseItem.OnServerEvent:Connect(Hunger.eat)
	task.spawn(function()
		while true do
			task.wait(1)
			local rain = if workspace:GetAttribute("Weather") == "Storm" then 1.5 else 1
			for _, player in Players:GetPlayers() do
				local hunger = math.max(0, (player:GetAttribute("Hunger") or 100) - Config.HungerPerSecond * rain)
				player:SetAttribute("Hunger", hunger)
				local humanoid = player.Character and player.Character:FindFirstChildOfClass("Humanoid")
				if humanoid and humanoid.Health > 0 then
					if hunger <= 0 then
						humanoid:TakeDamage(Config.StarveDamage)
					elseif hunger > 60 and humanoid.Health < humanoid.MaxHealth then
						humanoid.Health += 1
					end
				end
			end
		end
	end)
end

return Hunger
