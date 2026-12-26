--!strict
-- Shows messages and the shop, when the game has one.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("Config"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes")
local gui = script.Parent
local pack = gui:WaitForChild("Pack")
local list = pack:WaitForChild("List")
local toast = gui:WaitForChild("Toast")
local label = gui:WaitForChild("Level")
local button = gui:WaitForChild("PackButton")

local state = { items = {} } :: any
local shown = 0

local function notify(text: string)
	shown += 1
	local mine = shown
	toast.Text = text
	toast.Visible = true
	task.delay(2.5, function()
		if shown == mine then
			toast.Visible = false
		end
	end)
end

local function redraw()
	label.Text = `{Config.Currency}: {state.items[Config.Currency] or 0}`
	if not pack.Visible then
		return
	end
	for _, child in list:GetChildren() do
		if child:IsA("Frame") then
			child:Destroy()
		end
	end
	for name, upgrade in Config.Upgrades do
		local owned = state.items[name] or 0
		local row = pack:WaitForChild("Row"):Clone()
		row.Name = name
		row.Title.Text = `{name} {owned}/{upgrade.max}`
		row.Detail.Text = `{math.floor(upgrade.price * upgrade.growth ^ owned)} {Config.Currency}`
		row.Action.Text = "Buy"
		row.Action.Visible = owned < upgrade.max
		row.Action.Activated:Connect(function()
			local _, message = Remotes.Craft:InvokeServer(name)
			notify(message)
		end)
		row.Visible = true
		row.Parent = list
	end
end

button.Visible = next(Config.Upgrades) ~= nil
button.Activated:Connect(function()
	pack.Visible = not pack.Visible
	redraw()
end)
Remotes.StateChanged.OnClientEvent:Connect(function(new)
	state = new
	redraw()
end)
Remotes.Notify.OnClientEvent:Connect(notify)
redraw()
