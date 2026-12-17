$ErrorActionPreference = 'Stop'

$TaskName = 'LuxuryPriceTrackerDaily1200'
$ProjectDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$NodeExe = (Get-Command node.exe -ErrorAction Stop).Source

$Action = New-ScheduledTaskAction `
  -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"& '$NodeExe' 'src\run-daily-task.mjs'`"" `
  -WorkingDirectory $ProjectDir

$Trigger = New-ScheduledTaskTrigger -Daily -At '12:00'

$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -RunOnlyIfNetworkAvailable `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Hours 2)

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Description 'Daily 12:00 luxury gold, watch & handbag price tracker (16 sources) + Excel export' `
  -Force | Out-Null

$task = Get-ScheduledTask -TaskName $TaskName
$info = Get-ScheduledTaskInfo -TaskName $TaskName
Write-Output "TaskName: $($task.TaskName)"
Write-Output "State: $($task.State)"
Write-Output "ProjectDir: $ProjectDir"
Write-Output "NodeExe: $NodeExe"
Write-Output "NextRunTime: $($info.NextRunTime)"
