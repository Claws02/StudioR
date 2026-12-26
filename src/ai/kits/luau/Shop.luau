--!strict
-- Upgrades bought with the game's own currency. Prices rise each time. The server decides what a purchase costs.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("Config"))
local PlayerData = require(script.Parent:WaitForChild("PlayerData"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes")

local Shop = {}

function Shop.price(player: Player, name: string): number
	local upgrade = Config.Upgrades[name]
	return math.floor(upgrade.price * upgrade.growth ^ PlayerData.count(player, name))
end

local function apply(player: Player)
	local humanoid = player.Character and player.Character:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.WalkSpeed = 16 + 3 * PlayerData.count(player, "Speed")
		humanoid.UseJumpPower = true
		humanoid.JumpPower = 50 + 6 * PlayerData.count(player, "Jump")
	end
end

function Shop.buy(player: Player, name: any): (boolean, string)
	local upgrade = type(name) == "string" and Config.Upgrades[name]
	if not upgrade then
		return false, "Not for sale"
	end
	if PlayerData.count(player, name) >= upgrade.max then
		return false, "Already at the top level"
	end
	if not PlayerData.take(player, { [Config.Currency] = Shop.price(player, name) }) then
		return false, `Not enough {Config.Currency}`
	end
	PlayerData.give(player, name, 1)
	apply(player)
	return true, `Bought {name}`
end

function Shop.start()
	Remotes.Craft.OnServerInvoke = Shop.buy
	Players.PlayerAdded:Connect(function(player)
		player.CharacterAdded:Connect(function()
			task.wait(0.2)
			apply(player)
		end)
	end)
end

return Shop
