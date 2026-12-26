--!strict
-- Obstacle courses: numbered checkpoints, parts that hurt, platforms that move and bars that spin.
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local PlayerData = require(script.Parent:WaitForChild("PlayerData"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes")

local Checkpoints = {}
local pads: { [number]: BasePart } = {}

local function reach(player: Player, stage: number)
	local best = PlayerData.count(player, "Stage")
	if stage <= best then
		return
	end
	PlayerData.give(player, "Stage", stage - best)
	PlayerData.addXp(player, 20)
	Remotes.Notify:FireClient(player, if pads[stage + 1] then `Checkpoint {stage}` else "You finished the course!")
end

local function onTouch(part: BasePart, action: (Player, Humanoid) -> ())
	part.Touched:Connect(function(hit)
		local character = hit.Parent
		local player = character and Players:GetPlayerFromCharacter(character)
		local humanoid = character and character:FindFirstChildOfClass("Humanoid")
		if player and humanoid and humanoid.Health > 0 then
			action(player, humanoid)
		end
	end)
end

function Checkpoints.start()
	for _, found in CollectionService:GetTagged("Checkpoint") do
		local pad = found :: BasePart
		local stage = pad:GetAttribute("Stage")
		pads[stage] = pad
		onTouch(pad, function(player)
			reach(player, stage)
		end)
	end
	for _, part in CollectionService:GetTagged("Hazard") do
		onTouch(part :: BasePart, function(_, humanoid)
			humanoid.Health = 0
		end)
	end
	for _, found in CollectionService:GetTagged("Mover") do
		local part = found :: BasePart
		local info = TweenInfo.new(part:GetAttribute("Seconds") or 3, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true)
		TweenService:Create(part, info, { CFrame = part.CFrame + part:GetAttribute("Travel") }):Play()
	end
	for _, found in CollectionService:GetTagged("Spinner") do
		local part = found :: BasePart
		task.spawn(function()
			local start, angle = part.CFrame, 0
			while part.Parent do
				angle += task.wait() * (part:GetAttribute("Speed") or 1)
				part.CFrame = start * CFrame.Angles(0, angle, 0)
			end
		end)
	end
	local function join(player: Player)
		player.CharacterAdded:Connect(function(character)
			task.wait(0.1)
			local pad = pads[PlayerData.count(player, "Stage")]
			if pad then
				character:PivotTo(pad.CFrame + Vector3.new(0, 4, 0))
			end
		end)
	end
	Players.PlayerAdded:Connect(join)
end

return Checkpoints
