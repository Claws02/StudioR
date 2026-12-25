--!strict
-- Plays the animations kept in ReplicatedStorage.Animations on any jointed model, with nothing uploaded to Roblox.
-- Movement shows on the device that runs this, so call it from a LocalScript. For everyone to see it, tell each player with a RemoteEvent.
--   local Clips = require(game.ReplicatedStorage.Clips)
--   Clips.play(model, "Wave")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")

type Key = { at: number, turn: CFrame, style: string, direction: Enum.EasingDirection }
type Clip = { length: number, loop: boolean, parts: { [string]: { Key } } }
type Joint = Motor6D | AnimationConstraint
type Playing = { name: string, clip: Clip, at: number, speed: number, joints: { [string]: Joint } }

local STYLES: { [string]: Enum.EasingStyle } = { Linear = Enum.EasingStyle.Linear, Cubic = Enum.EasingStyle.Cubic, CubicV2 = Enum.EasingStyle.Cubic, Elastic = Enum.EasingStyle.Elastic, Bounce = Enum.EasingStyle.Bounce }
local Clips = {}
local cache: { [string]: Clip } = {}
local playing: { [Model]: Playing } = {}

local function read(name: string): Clip?
	if cache[name] then
		return cache[name]
	end
	local folder = ReplicatedStorage:WaitForChild("Animations", 10)
	local sequence = folder and folder:WaitForChild(name, 10)
	if not sequence or not sequence:IsA("KeyframeSequence") then
		warn(`There is no animation called {name}`)
		return nil
	end
	local clip: Clip = { length = 0, loop = sequence.Loop, parts = {} }
	for _, keyframe in sequence:GetChildren() do
		if keyframe:IsA("Keyframe") then
			clip.length = math.max(clip.length, keyframe.Time)
			for _, pose in keyframe:GetDescendants() do
				if pose:IsA("Pose") and pose.Weight > 0 then
					local keys = clip.parts[pose.Name] or {}
					clip.parts[pose.Name] = keys
					table.insert(keys, { at = keyframe.Time, turn = pose.CFrame, style = pose.EasingStyle.Name, direction = Enum.EasingDirection[pose.EasingDirection.Name] })
				end
			end
		end
	end
	for _, keys in clip.parts do
		table.sort(keys, function(a, b)
			return a.at < b.at
		end)
	end
	cache[name] = clip
	return clip
end

local function jointsOf(model: Model): { [string]: Joint }
	local joints: { [string]: Joint } = {}
	for _, joint in model:GetDescendants() do
		if joint:IsA("Motor6D") and joint.Part1 then
			joints[joint.Part1.Name] = joint
		elseif joint:IsA("AnimationConstraint") and joint.Attachment1 and joint.Attachment1.Parent then
			joints[joint.Attachment1.Parent.Name] = joint
		end
	end
	return joints
end

local function turnAt(keys: { Key }, at: number): CFrame
	local before, after = keys[1], nil :: Key?
	for _, key in keys do
		if key.at <= at then
			before = key
		else
			after = key
			break
		end
	end
	if not after or before == after or before.style == "Constant" then
		return before.turn
	end
	local part = (at - before.at) / (after.at - before.at)
	return before.turn:Lerp(after.turn, TweenService:GetValue(math.clamp(part, 0, 1), STYLES[before.style] or Enum.EasingStyle.Linear, before.direction))
end

function Clips.stop(model: Model)
	local now = playing[model]
	playing[model] = nil
	if now then
		for _, joint in now.joints do
			joint.Transform = CFrame.identity
		end
	end
end

function Clips.play(model: Model, name: string, speed: number?)
	local clip = read(name)
	if not clip then
		return
	end
	local now = playing[model]
	if now and now.name == name and clip.loop then
		now.speed = speed or 1
		return
	end
	playing[model] = { name = name, clip = clip, at = 0, speed = speed or 1, joints = jointsOf(model) }
end

function Clips.current(model: Model): string?
	return if playing[model] then playing[model].name else nil
end

-- PreSimulation comes after Roblox's own Animator has written its pose, so these win.
RunService.PreSimulation:Connect(function(passed)
	for model, now in playing do
		if not model:IsDescendantOf(workspace) then
			playing[model] = nil
			continue
		end
		now.at += passed * now.speed
		if now.at >= now.clip.length then
			if now.clip.loop and now.clip.length > 0 then
				now.at %= now.clip.length
			else
				Clips.stop(model)
				continue
			end
		end
		for part, keys in now.clip.parts do
			local joint = now.joints[part]
			if joint then
				joint.Transform = joint.Transform:Lerp(turnAt(keys, now.at), math.min(1, passed * 22))
			end
		end
	end
end)

return Clips
