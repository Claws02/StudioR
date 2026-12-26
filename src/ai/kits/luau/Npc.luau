--!strict
-- A friendly character. Set these on the model: Mode ("Stand", "Wander", "Patrol" or "Follow"), Speed, Range and Lines (one per row).
-- Patrol walks between the parts inside a folder named "Path" next to this script.
local PathfindingService = game:GetService("PathfindingService")
local Players = game:GetService("Players")

local npc = script.Parent :: Model
local humanoid = npc:WaitForChild("Humanoid") :: Humanoid
local root = npc:WaitForChild("HumanoidRootPart") :: BasePart
local home = root.Position
local mode = npc:GetAttribute("Mode") or "Stand"
local range = npc:GetAttribute("Range") or 24
humanoid.WalkSpeed = npc:GetAttribute("Speed") or 10

local function walkTo(goal: Vector3)
	local path = PathfindingService:CreatePath({ AgentRadius = 2, AgentHeight = 5, AgentCanJump = true })
	local ok = pcall(function()
		path:ComputeAsync(root.Position, goal)
	end)
	if not ok or path.Status ~= Enum.PathStatus.Success then
		humanoid:MoveTo(goal)
		humanoid.MoveToFinished:Wait()
		return
	end
	for _, point in path:GetWaypoints() do
		if point.Action == Enum.PathWaypointAction.Jump then
			humanoid.Jump = true
		end
		humanoid:MoveTo(point.Position)
		if not humanoid.MoveToFinished:Wait() then
			return
		end
	end
end

local lines = string.split(npc:GetAttribute("Lines") or "", "\n")
if lines[1] ~= "" then
	local head = npc:WaitForChild("Head") :: BasePart
	local bubble = Instance.new("BillboardGui")
	bubble.Size = UDim2.fromScale(9, 2)
	bubble.StudsOffset = Vector3.new(0, 3, 0)
	bubble.Enabled = false
	bubble.Parent = head
	local text = Instance.new("TextLabel")
	text.Size = UDim2.fromScale(1, 1)
	text.BackgroundColor3 = Color3.fromRGB(250, 250, 250)
	text.TextColor3 = Color3.fromRGB(25, 25, 25)
	text.TextScaled = true
	text.Parent = bubble
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0.25, 0)
	corner.Parent = text
	local prompt = Instance.new("ProximityPrompt")
	prompt.ActionText = "Talk"
	prompt.ObjectText = npc.Name
	prompt.RequiresLineOfSight = false
	prompt.Parent = root
	local at = 0
	prompt.Triggered:Connect(function()
		at = at % #lines + 1
		local mine = at
		text.Text = lines[at]
		bubble.Enabled = true
		task.wait(4)
		if at == mine then
			bubble.Enabled = false
		end
	end)
end

local random = Random.new()
if mode == "Wander" then
	while humanoid.Health > 0 do
		walkTo(home + Vector3.new(random:NextNumber(-range, range), 0, random:NextNumber(-range, range)))
		task.wait(random:NextNumber(1, 4))
	end
elseif mode == "Patrol" then
	local path = npc:FindFirstChild("Path")
	while path and humanoid.Health > 0 do
		local points = path:GetChildren()
		table.sort(points, function(a, b)
			return a.Name < b.Name
		end)
		for _, point in points do
			if point:IsA("BasePart") then
				walkTo(point.Position)
			end
		end
		task.wait(0.5)
	end
elseif mode == "Follow" then
	while humanoid.Health > 0 do
		local nearest, best = nil, range
		for _, player in Players:GetPlayers() do
			local character = player.Character
			if character then
				local away = (character:GetPivot().Position - root.Position).Magnitude
				if away < best then
					nearest, best = character, away
				end
			end
		end
		if nearest and best > 7 then
			humanoid:MoveTo(nearest:GetPivot().Position)
		end
		task.wait(0.3)
	end
end
