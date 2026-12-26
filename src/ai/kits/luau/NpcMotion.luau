--!strict
-- Swings the arms and legs of non-player characters as they walk. Runs on each player's device, so it costs the server nothing.
local CollectionService = game:GetService("CollectionService")
local RunService = game:GetService("RunService")

local SWING: { [string]: number } = { ["Left Shoulder"] = 0.7, ["Right Shoulder"] = -0.7, ["Left Hip"] = -0.8, ["Right Hip"] = 0.8 }
local walkers: { [Instance]: { root: BasePart, joints: { [Motor6D]: { base: CFrame, swing: number } }, phase: number } } = {}

local function add(npc: Instance)
	local root = npc:WaitForChild("HumanoidRootPart", 10)
	local torso = npc:WaitForChild("Torso", 10)
	if not root or not torso then
		return
	end
	local joints: { [Motor6D]: { base: CFrame, swing: number } } = {}
	for name, swing in SWING do
		local joint = torso:WaitForChild(name, 10)
		if joint and joint:IsA("Motor6D") then
			joints[joint] = { base = joint.C0, swing = swing }
		end
	end
	walkers[npc] = { root = root :: BasePart, joints = joints, phase = 0 }
end

for _, npc in CollectionService:GetTagged("Walker") do
	task.spawn(add, npc)
end
CollectionService:GetInstanceAddedSignal("Walker"):Connect(add)
CollectionService:GetInstanceRemovedSignal("Walker"):Connect(function(npc)
	walkers[npc] = nil
end)

RunService.RenderStepped:Connect(function(passed)
	for _, walker in walkers do
		local velocity = walker.root.AssemblyLinearVelocity
		local speed = Vector3.new(velocity.X, 0, velocity.Z).Magnitude
		walker.phase += passed * speed * 0.75
		local amount = math.min(1, speed / 8)
		for joint, move in walker.joints do
			joint.C0 = move.base * CFrame.Angles(math.sin(walker.phase) * move.swing * amount, 0, 0)
		end
	end
end)
