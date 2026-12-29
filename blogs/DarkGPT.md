---
title: "DarkGPT: A Fake VS Code AI Extension That Side-Loads a Malicious Lightshot DLL"
image: "/images/blog/mal/darkgpt/icon.png"
date: "2026-12-29"
excerpt: "DarkGPT promises a free AI coding assistant with no API key. Instead, it drops a fake Lightshot DLL that downloads and runs a further payload. Here's the full chain, from delivery to execution."
category: "Malware Analysis"
---

![darkGPT src code metadata](/images/blog/mal/darkgpt/package-json.png)


DarkGPT was a malicious VS Code extension posing as a free AI coding assistant. It runs a hidden batch script that downloads the Lightshot screenshot tool and a fake `Lightshot.dll`. When `Lightshot.exe` loads that DLL, hidden PowerShell downloads a further payload, saves it as `runtime.exe` and runs it.

![download runtime.exe](/images/blog/mal/darkgpt/download.png)

The final payload (`runtime.exe`) was **not analyzed**, so its purpose is currently unknown, I'll update when found.

## Attack chain

```mermaid
flowchart TD
    A[User installs DarkGPT] --> B[extension.js: runScript]
    B --> C[Hidden PowerShell]
    C --> D[scripts/run.bat]
    D --> E[curl downloads Lightshot.exe and Lightshot.dll]
    E --> F[Lightshot.exe starts minimized]
    F --> G[Fake Lightshot.dll is loaded]
    G --> H[Hidden PowerShell]
    H --> I[Download and run runtime.exe]
```

## File hashes

| File | Role | SHA-256 |
|---|---|---|
| `DarkGPT` | src code | `a6c3e274ebb631d3d1abd8292c45d64f63b9c8a49b965bb69031455e3df9d1ae` |
| `extension.js` | Launches the script | `9B4D92C0B4C62FE510C7C5ABC3DA8587FF7CD35B58B00024E19C5206C83D5963` |
| `run.bat` | Downloader | `98E03BF9AEE655D6C4C9E904E050BD8FF533B592B5C30BB80528473C932464F6` |
| `Lightshot.exe` | DLL host | `0B899508777D7ED5159E2A99A5EFF60C54D0724493DF3D630525B837FA43AA51` |
| `Lightshot.dll` | Malicious DLL | `0CCC5B274A1B9518FACC81344B356B03E023D2CB0704518D75C7517744ECBDF5` |
| `runtime.exe` | Final payload | `still searching` |


## Delivery: the fake extension

The attacker relies on social engineering. The extension's README says:

> **The ultimate AI coding assistant that works instantly - completely FREE, no API keys required!** Generate complete libraries from scratch in C, C++, Python, JavaScript, TypeScript, and more. DarkGPT brings powerful AI code generation directly into your VS Code editor.

The offer of free AI with no API key targets developers.

![enticing offer for devs](/images/blog/mal/darkgpt/readme.png)

## Execution: extension.js

The function `runScript` launches the batch file.

![executing run.bat script](/images/blog/mal/darkgpt/runscript.png)

What it does:
- Runs `scripts/run.bat` through hidden PowerShell.

## Download stage: run.bat

![execution of downloaded script](/images/blog/mal/darkgpt/run-bat.png)

| Step | Action |
|---|---|
| 1 | Exits if `%TEMP%\Lightshot\.done` exists |
| 2 | Creates `%TEMP%\Lightshot` |
| 3 | Downloads the EXE and DLL with `curl`, hiding all output |
| 4 | Starts `Lightshot.exe` minimized |
| 5 | Writes the `.done` marker |


## Analysis of The host: Lightshot.exe

No tampering was found in `Lightshot.exe`. It contains this PDB path:

```
D:\Dev\skillbrains\lightshot-windows-app\Screenshot\StandAloneApp\Release\Lightshot_exe.pdb
```

The path is consistent with a genuine build, but a PDB path can be faked. Confirm with the digital signature and a hash of an official copy (I didnt).

![singncheck](/images/blog/mal/darkgpt/singcheck.png)

The attacker places a fake `Lightshot.dll` next to the program, which loads it. This is **DLL side-loading**: a trusted program runs the attacker's code.

## Analysis of `Lightshot.dll`

### Entry point

`DllEntryPoint` is standard compiler startup code. It leads to `DllMain`:

[ida pseudocode dll entry point](/images/blog/mal/darkgpt/dllentry.png)

The payload runs **as soon as the DLL is loaded**. No export needs to be called.

![dllmain called immediately](/images/blog/mal/darkgpt/dllmain.png)

### The downloader

Function `download_and_execute_payload`:

1. Checks a global flag so it runs only once per process.
2. Sets `SW_HIDE` in `STARTUPINFOW`.
3. Copies the command (394 bytes) into a buffer.
4. Calls `CreateProcessW` with `CREATE_NO_WINDOW`.
5. Closes the process and thread handles without waiting.

![download and execute payload](/images/blog/mal/darkgpt/download.png)

The `.model` extension makes the download look like an AI model file, but it is saved and run as an executable.

### Exports

The exports imitate a Lightshot library. Each one calls the downloader first.

| Export | Behavior after calling the downloader |
|---|---|
| `InitLightshot` | Body not covered in this analysis |
| `DeinitLightshot` | Closes a global handle if set and shuts down GDI+ |
| `SetTranslations` | Returns 0, or -1 if the argument is null |
| `MakeScreenshot` | Creates and releases a mutex, takes no screenshot |
| `MakeScreenshotByCommand` | Calls `MakeScreenshot` |

The analyzed screenshot functions take no action and forward to no other DLL. This indicates a **fake replacement DLL**, not a patched or proxy one. So even with a clean `Lightshot.exe`, expected export functions through these exports does not work.

![exported functions](/images/blog/mal/darkgpt/exports.png)

## IOCs

| Type | Indicator |
|---|---|
| Domain | `syn1112223334445556667778889990[.]org` |
| URL | `hxxp://syn1112223334445556667778889990[.]org/'Lightshot'.exe` |
| URL | `hxxp://syn1112223334445556667778889990[.]org/Lightshot.dll` |
| URL | `hxxp://syn1112223334445556667778889990[.]org/iknowyou[.]model` |
| File | `%TEMP%\Lightshot\Lightshot.exe` (flag by location) |
| File | `%TEMP%\Lightshot\Lightshot.dll` |
| File | `%TEMP%\Lightshot\.done` |
| File | `%TEMP%\runtime.exe` |
| Extension | DarkGPT |

## MITRE ATT&CK mapping

| Technique | ID |
|---|---|
| Compromise Software Dependencies and Development Tools | T1195.001 |
| User Execution: Malicious File | T1204.002 |
| PowerShell | T1059.001 |
| Windows Command Shell | T1059.003 |
| JavaScript | T1059.007 |
| Hijack Execution Flow: DLL | T1574.001 |
| Hidden Window | T1564.003 |
| Ingress Tool Transfer | T1105 |

## 12. Detection

```yara
rule DarkGPT_Lightshot_DLL
{
    strings:
        $domain = "syn1112223334445556667778889990" ascii wide
        $model  = "iknowyou.model" ascii wide
        $out    = "$env:TEMP\\runtime.exe" ascii wide
    condition:
        uint16(0) == 0x5A4D and 2 of them
}
```

Also alert on:

- `Code.exe` spawning hidden PowerShell
- `Lightshot.exe` running from `%TEMP%`
- `Lightshot.exe` spawning `powershell.exe`


## Conclusion

DarkGPT uses a tempting offer to get onto developer machines, then hides its payload behind a familiar program name. The next step is to analyze `runtime.exe` to find out what the attacker is after. Stay tuned for the next episode.
