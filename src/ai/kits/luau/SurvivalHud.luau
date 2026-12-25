--!strict
-- Fills in the on-screen interface: health, hunger, level, backpack and crafting.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("Config"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes")
local player = Players.LocalPlayer
local gui = script.Parent
local bars = gui:WaitForChild("Bars")
local pack = gui:WaitForChild("Pack")
local list = pack:WaitForChild("List")
local toast = gui:WaitForChild("Toast")
local levelLabel = gui:WaitForChild("Level")

local state = { items = {}, xp = 0, level = 1, nextLevel = 100 } :: any

local function setBar(name: string, share: number)
	bars:WaitForChild(name):WaitForChild("Fill").Size = UDim2.fromScale(math.clamp(share, 0, 1), 1)
end

local function describe(cost: { [string]: number }): string
	local parts = {}
	for item, amount in cost do
		table.insert(parts, `{amount} {item}`)
	end
	table.sort(parts)
	return table.concat(parts, ", ")
end

local function row(order: number, title: string, detail: string, button: string?, pressed: (() -> ())?)
	local frame = pack:WaitForChild("Row"):Clone()
	frame.Name = title
	frame.LayoutOrder = order
	frame.Title.Text = title
	frame.Detail.Text = detail
	frame.Action.Visible = button ~= nil
	if button and pressed then
		frame.Action.Text = button
		frame.Action.Activated:Connect(pressed)
	end
	frame.Visible = true
	frame.Parent = list
end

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
	levelLabel.Text = `Level {state.level}   {state.xp}/{state.nextLevel} XP`
	if not pack.Visible then
		return
	end
	for _, child in list:GetChildren() do
		if child:IsA("Frame") then
			child:Destroy()
		end
	end
	local order = 0
	for item, amount in state.items do
		if amount > 0 then
			order += 1
			local food = Config.Food[item]
			row(order, `{item} x{amount}`, if food then `Fills {food} hunger` else "", if food then "Eat" else nil, function()
				Remotes.UseItem:FireServer(item)
			end)
		end
	end
	for name, recipe in Config.Recipes do
		order += 1
		row(100 + order, `Make {name}`, describe(recipe.cost) .. (if recipe.fire then ", by a fire" else ""), "Craft", function()
			local _, message = Remotes.Craft:InvokeServer(name)
			notify(message)
		end)
	end
end

gui:WaitForChild("PackButton").Activated:Connect(function()
	pack.Visible = not pack.Visible
	redraw()
end)
Remotes.StateChanged.OnClientEvent:Connect(function(new)
	state = new
	redraw()
end)
Remotes.Notify.OnClientEvent:Connect(notify)

player:GetAttributeChangedSignal("Hunger"):Connect(function()
	setBar("Hunger", (player:GetAttribute("Hunger") or 100) / 100)
end)

local function watch(character: Model)
	local humanoid = character:WaitForChild("Humanoid") :: Humanoid
	setBar("Health", humanoid.Health / humanoid.MaxHealth)
	humanoid.HealthChanged:Connect(function(health)
		setBar("Health", health / humanoid.MaxHealth)
	end)
end
if player.Character then
	watch(player.Character)
end
player.CharacterAdded:Connect(watch)
redraw()
