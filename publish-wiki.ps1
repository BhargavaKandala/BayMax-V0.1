# Copy the reviewed BayMax pages into an initialized GitHub Wiki.
[CmdletBinding()]
param([switch]$Preview)
$ErrorActionPreference = 'Stop'
$repo = 'https://github.com/BhargavaKandala/BayMax-V0.1'
$source = Join-Path $PSScriptRoot 'docs\wiki'
$pages = @('Home.md','Sprint-2.md','Sprint-3.md','Sprint-4.md','Sprint-5.md','Sprint-6.md','Sprint-7.md','Sprint-8.md','Sprint-9.md','Sprint-10.md','Sprint-11.md','Sprint-12.md','Sprint-13.md','Sprint-14.md','Sprint-15.md','Sprint-16.md','Sprint-17.md','Sprint-18.md','Sprint-19.md','Sprint-20.md','Sprint-21.md','Sprint-22.md','Sprint-23.md','Sprint-24.md','Sprint-tracker.md','GitHub-learning-plan.md')
$folder = Join-Path $PSScriptRoot ('tmp\wiki-' + [guid]::NewGuid().ToString('N'))
$utf8 = [System.Text.UTF8Encoding]::new($false)
New-Item -ItemType Directory -Path $folder -Force | Out-Null
if (-not $Preview) {
    & git clone --quiet -- "$repo.wiki.git" $folder
    if ($LASTEXITCODE) {
        throw "Check GitHub access. For a new Wiki, create Home at $repo/wiki and save BayMax as its text."
    }
}
foreach ($page in $pages) {
    $content = [IO.File]::ReadAllText((Join-Path $source $page))
    foreach ($target in $pages) {
        $slug = [IO.Path]::GetFileNameWithoutExtension($target)
        $content = $content.Replace("]($target)","]($repo/wiki/$slug)")
    }
    $dest = Join-Path $folder $page
    if (Test-Path -LiteralPath $dest) {
        $file = Get-Item -LiteralPath $dest -Force
        if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Unexpected Wiki symlink.'}
        $existing = [IO.File]::ReadAllText($dest).Replace(([char]13).ToString(), '').Trim()
        if ($existing -ceq $content.Replace(([char]13).ToString(), '').Trim()) {continue}
        if ($page -ne 'Home.md' -or $existing -notmatch '^(?:#\s*)?BayMax\.?$') {
            throw "Existing $page has content. Merge it in $folder before publishing. No remote change made."
        }
    }
    [IO.File]::WriteAllText($dest, $content, $utf8)
}
if ($Preview) {
    Write-Host "Local preview only. See $folder"
    return
}
& git -C $folder add -- @pages
if ($LASTEXITCODE) {throw 'Could not stage the Wiki pages.'}
& git -C $folder diff --cached --quiet
if ($LASTEXITCODE -eq 0) {Write-Host 'Wiki already matches the guide.'; return}
if ($LASTEXITCODE -ne 1) {throw 'Could not compare the Wiki changes.'}
$name = & git -C $PSScriptRoot config user.name
$email = & git -C $PSScriptRoot config user.email
if (-not $name -or -not $email) {throw 'Configure your Git author before publishing.'}
& git -C $folder -c "user.name=$name" -c "user.email=$email" commit -m 'Publish the BayMax sprint walkthrough and GitHub learning plan'
if ($LASTEXITCODE) {throw 'Wiki commit failed.'}
& git -C $folder push origin HEAD
if ($LASTEXITCODE) {throw 'Could not push. Fetch and review the remote before retrying.'}
$head = & git -C $folder rev-parse HEAD
$remote = & git -C $folder ls-remote origin HEAD
if ($LASTEXITCODE -or $remote -notmatch "^$head\s") {throw 'Verify the published Wiki commit.'}
Write-Host "Verified $repo/wiki"
