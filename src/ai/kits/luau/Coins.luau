--!strict
-- Things to pick up by touching them. Anything tagged "Coin" works, with an optional Worth attribute.
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("Config"))
local PlayerData = require(script.Parent:WaitForChild("PlayerData"))

local Coins = {}

local function setup(coin: Instance)
	if not coin:IsA("BasePart") then
		return
	end
	local ready = true
	coin.Touched:Connect(function(hit)
		local player = hit.Parent and Players:GetPlayerFromCharacter(hit.Parent)
		if not ready or not player or not PlayerData.get(player) then
			return
		end
		ready = false
		local worth = (coin:GetAttribute("Worth") or 1) * (1 + PlayerData.count(player, "Coin value"))
		PlayerData.give(player, Config.Currency, worth)
		PlayerData.addXp(player, worth)
		coin.Transparency = 1
		task.wait(Config.CoinRespawn)
		coin.Transparency = 0
		ready = true
	end)
end

function Coins.start()
	for _, coin in CollectionService:GetTagged("Coin") do
		setup(coin)
	end
	CollectionService:GetInstanceAddedSignal("Coin"):Connect(setup)
end

return Coins
