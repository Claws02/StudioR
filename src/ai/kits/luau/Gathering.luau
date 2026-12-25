--!strict
-- Trees, rocks and bushes that give items and grow back. Anything tagged "Resource" with a Kind attribute works.
local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("Config"))
local PlayerData = require(script.Parent:WaitForChild("PlayerData"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes")

local Gathering = {}

local function setShown(node: Instance, shown: boolean)
	for _, part in node:GetDescendants() do
		if part:IsA("BasePart") then
			if part:GetAttribute("Solid") == nil then
				part:SetAttribute("Solid", part.CanCollide)
			end
			part.Transparency = if shown then 0 else 1
			part.CanCollide = shown and part:GetAttribute("Solid") == true
		elseif part:IsA("ProximityPrompt") then
			part.Enabled = shown
		end
	end
end

local function setup(node: Instance)
	local kind = node:GetAttribute("Kind")
	local settings = Config.Resources[kind]
	if not settings then
		warn(`{node:GetFullName()} has no known Kind`)
		return
	end
	local home = if node:IsA("Model") then node.PrimaryPart else node
	if not home or home:FindFirstChildOfClass("ProximityPrompt") then
		return
	end
	local prompt = Instance.new("ProximityPrompt")
	prompt.ActionText = settings.action
	prompt.ObjectText = settings.name
	prompt.HoldDuration = settings.hold
	prompt.MaxActivationDistance = 11
	prompt.RequiresLineOfSight = false
	prompt.Parent = home

	local left = settings.hits
	prompt.Triggered:Connect(function(player)
		if left <= 0 then
			return
		end
		left -= 1
		local amount = settings.amount
		if settings.tool and PlayerData.count(player, settings.tool) > 0 then
			amount *= 2
		end
		PlayerData.give(player, settings.item, amount)
		PlayerData.addXp(player, settings.xp)
		Remotes.Notify:FireClient(player, `+{amount} {settings.item}`)
		if left == 0 then
			setShown(node, false)
			task.wait(settings.regrow)
			left = settings.hits
			setShown(node, true)
		end
	end)
end

function Gathering.start()
	for _, node in CollectionService:GetTagged("Resource") do
		setup(node)
	end
	CollectionService:GetInstanceAddedSignal("Resource"):Connect(setup)
end

return Gathering
