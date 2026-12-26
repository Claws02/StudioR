--!strict
-- Plays the clip named in a model's WalkClip attribute while it moves and IdleClip while it stands. Set both with the Animate tool.
-- The same attributes on ReplicatedStorage.Animations apply to every player's character.
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local Clips = require(ReplicatedStorage:WaitForChild("Clips"))
local folder = ReplicatedStorage:WaitForChild("Animations")

local function drive(model: Model, source: Instance)
	local root = model:FindFirstChild("HumanoidRootPart") or model.PrimaryPart
	if not root or not root:IsA("BasePart") then
		return
	end
	local velocity = root.AssemblyLinearVelocity
	local walk, idle = source:GetAttribute("WalkClip"), source:GetAttribute("IdleClip")
	local want = if Vector3.new(velocity.X, 0, velocity.Z).Magnitude > 0.6 then walk else idle
	local now = Clips.current(model)
	if type(want) == "string" then
		if now == nil or now == walk or now == idle then
			Clips.play(model, want)
		end
	elseif now ~= nil and (now == walk or now == idle) then
		Clips.stop(model)
	end
end

RunService.Heartbeat:Connect(function()
	for _, model in CollectionService:GetTagged("Animated") do
		if model:IsA("Model") and model:IsDescendantOf(workspace) then
			drive(model, model)
		end
	end
	for _, player in Players:GetPlayers() do
		if player.Character then
			drive(player.Character, folder)
		end
	end
end)
