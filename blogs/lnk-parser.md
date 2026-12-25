---
title: "Writing a .lnk Parser from Scratch, and Dissecting a Malicious Shortcut"
image: "/images/blog/tool-development/lnk-parser.png"
date: "2026-12-25"
excerpt: "A Windows Shell Link (.lnk) is a binary pointer-plus-metadata structure that tells the system where to find a target, how to launch it, and carries a snapshot of its attributes. This article shows how to write a complete .lnk parser from the [MS-SHLLINK] specification"
category: "Tool Development"
---


A Windows shortcut file, the kind that ends in `.lnk`, is not a text file and it is not a script. It is a binary file that follows a documented layout called the Shell Link format. The shortcut does not contain the program it points to. It only contains the information Windows needs to find that program, the arguments to pass to it, the icon to show, the window size to use, and a few other optional details. When a user double clicks a shortcut, Windows reads this binary file, extracts the target path and arguments, and then calls the normal process creation API to start the target.

Because the file is binary, every value inside it has a fixed position or a length prefix that tells you where the next value starts. That is the whole game. Once you understand the order of the structures and how each one is delimited, writing a parser becomes a matter of reading bytes and following the spec.

The official document is `[MS-SHLLINK]` from Microsoft. Every structure name in this article comes from that document. The spec is short enough that you can read it in one sitting, and it is the only reference you need to write a complete parser.

## The overall layout of a `.lnk` file

A `.lnk` file is made of a small number of sections, and they always appear in the same order:

The fixed header comes first. It is always 76 bytes long and it tells you which optional sections follow by way of a bitmask.

After the header comes the target ID list, if the header flags say it is present. This is a list of shell namespace items that describe the target path from the root of the shell namespace down to the file.

After that comes the link info block, if present. This carries the absolute path, the network path, and information about the volume the target lives on.

After that comes a group of optional strings, each one present only if its corresponding flag is set. These are the name of the shortcut, the relative path, the working directory, the command line arguments, and the icon location.

Finally comes the extra data section. This is a chain of optional blocks, each one tagged with a signature and a length, and the chain ends with a four byte terminal block whose value is zero.

If you get the order right, and if you always advance your read position by exactly the number of bytes the current structure consumes, you will never lose alignment. Losing alignment is the only real failure mode in a `.lnk` parser. Every bug you write will come from reading one byte too few or one byte too many.

## Reading the header

The header is 76 bytes, and every field has a fixed offset. The most reliable way to write this is to define small helper functions that read a 16 bit, 32 bit, or 64 bit little endian value from a byte pointer, and then read fields by offset. Windows binary formats are little endian, so the least significant byte comes first.

```
static uint16_t rd16(const uint8_t *p) {
    return (uint16_t)p[0] | ((uint16_t)p[1] << 8);
}

static uint32_t rd32(const uint8_t *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) |
           ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static uint64_t rd64(const uint8_t *p) {
    return (uint64_t)rd32(p) | ((uint64_t)rd32(p + 4) << 32);
}
```

With those helpers in hand, the header fields are simply offsets into the file. The header size is at offset zero and it should always equal `0x4C`, which is 76 in decimal. If it does not, the file is not a valid shell link and you should stop. The class identifier, called LinkCLSID, is the 16 bytes at offset `0x04`, and it should equal `01140200-0000-0000-C000-000000000046`. Again, if it does not match, stop, because you are not looking at a shell link.

The link flags are a 32 bit value at offset `0x14`. Each bit tells you whether a particular optional structure appears later in the file, so this value is effectively your roadmap. You should decode every bit and print it, because the flags tell you exactly which sections to expect.

```
uint32_t flags = rd32(data + 0x14);

if (flags & (1u << 0)) printf("HasLinkTargetIDList\n");
if (flags & (1u << 1)) printf("HasLinkInfo\n");
if (flags & (1u << 2)) printf("HasName\n");
if (flags & (1u << 3)) printf("HasRelativePath\n");
if (flags & (1u << 4)) printf("HasWorkingDir\n");
if (flags & (1u << 5)) printf("HasArguments\n");
if (flags & (1u << 6)) printf("HasIconLocation\n");
if (flags & (1u << 7)) printf("IsUnicode\n");
```

The full set of flag bits is documented in the spec, and you should define a constant for each one so the code stays readable. The bit at position 7, called IsUnicode, is especially important, because it tells you how to interpret every string in the file. If it is set, all strings are UTF-16 little endian. If it is not set, all strings are single byte ANSI.

The file attributes are at offset `0x18` and follow the standard Windows file attribute bits. You can decode them the same way as the flags. The three timestamps are at offsets `0x1C`, `0x24`, and `0x2C`. Each is a 64 bit Windows FILETIME, which counts 100 nanosecond intervals since the year 1601. To convert it into a readable date, divide by ten million to get seconds, then subtract 11644473600 to move the epoch to 1970, then pass the result to `gmtime`.

```
uint64_t ft = rd64(data + 0x1C);
uint64_t secs = ft / 10000000ULL;
time_t t = (time_t)(secs - 11644473600ULL);
struct tm *tm = gmtime(&t);
```

A FILETIME of zero means the field is not set. You should special case that so you do not try to print a date from the year 1601.

The file size is at offset `0x34`, the icon index is at offset `0x38`, the show command is at offset `0x3C`, and the hotkey is at offset `0x40`. The remaining fields are reserved and you can print them without interpretation. After you finish the header, set your position to `0x4C` and start reading optional sections.

## Reading the target ID list

The target ID list is present only when the `HasLinkTargetIDList` flag is set. It starts with a 16 bit size that tells you how many bytes the entire list occupies, including the size field itself. After that, the list is a sequence of items. Each item starts with a 16 bit length. A length of zero means the end of the list, and that zero is called the terminal ID.

```
uint16_t idlist_size = rd16(data + pos);
pos += 2;

size_t idlist_end = pos + idlist_size;

while (pos + 2 <= idlist_end) {
    uint16_t item_size = rd16(data + pos);
    if (item_size == 0) {
        pos += 2;
        break;
    }
    /* item payload is item_size - 2 bytes */
    pos += item_size;
}
```

The payload of each item is a shell namespace item identifier, and its internal format depends on the type of the item. You do not need to parse every item type to write a useful parser. Printing the raw bytes as hex, plus an ASCII column for the printable bytes, is enough to see the path pieces in plain text. For example, a file item will contain the file name as ASCII or UTF-16, and you will see it clearly in the dump. A drive item will contain the drive letter. A folder item will contain the folder name.

One thing to watch for is that the size field of an item includes the two byte length prefix, so the payload is `item_size - 2` bytes. This is the first place where a parser commonly loses alignment. If you forget to include the length prefix in the size, every subsequent item will be off by two bytes and everything after that will be garbage.

## Reading the link info block

The link info block is present only when the `HasLinkInfo` flag is set. It starts with a 32 bit size, followed by a 32 bit flags field, followed by a series of 32 bit offsets. The offsets tell you where the volume information, the local base path, the network link, and the common path suffix live inside the block. They are relative to the start of the link info block, not to the start of the file, so you have to add the block's start position to each one.

```
uint32_t li_size = rd32(data + pos);
uint32_t li_flags = rd32(data + pos + 4);
uint32_t vol_offset = rd32(data + pos + 8);
uint32_t local_path_offset = rd32(data + pos + 12);
uint32_t network_offset = rd32(data + pos + 16);
uint32_t suffix_offset = rd32(data + pos + 20);
```

The local base path is a null terminated ANSI string at `pos + local_path_offset`. The common path suffix is another null terminated ANSI string at `pos + suffix_offset`. To reconstruct the full path you concatenate them.

```
print_ansi(data + pos + local_path_offset, maxlen);
print_ansi(data + pos + suffix_offset, maxlen);
```

The volume information is a small structure at `pos + vol_offset`. Its first 32 bit value is its size, the second is the drive type, and the third is the volume serial number. Printing the serial number in hex is useful, because it lets you correlate shortcuts that were created on the same machine.

One detail about the link info block is that its flags tell you which of the offsets are meaningful. If the local base path flag is not set, the local path offset is irrelevant. If the network link flag is not set, the network offset is irrelevant. You should check the flags before following an offset, because some offsets may be zero and following them will read the wrong data.

After you finish the block, advance your position by `li_size`, because that is how many bytes the block occupies.

## Reading the optional strings

Each optional string is present only if its flag is set. The format is always the same. There is a 16 bit character count, followed by that many characters. If the `IsUnicode` flag is set, each character is two bytes, so the number of bytes to read is the count times two. If the flag is clear, each character is one byte.

```
uint16_t count = rd16(data + pos);
pos += 2;
size_t bytes = (size_t)count * (unicode ? 2 : 1);
```

The five strings are Name, RelativePath, WorkingDir, Arguments, and IconLocation. They appear in that order, and each one is read only if its flag is set. This is the second place where parsers lose alignment, for the same reason as before, namely forgetting the length multiplier. If `IsUnicode` is set and you forget to multiply by two, you will read half the string and start the next field in the middle of the current one. Every field after that will be wrong.

The strings themselves are not null terminated inside the length. The count tells you exactly how many characters are present, and you should stop at that count even if there is a zero byte somewhere in the middle. Do not use `strlen` on them, because they may contain embedded zeros or non ASCII code units.

To print a UTF-16 string correctly, you need to convert it to UTF-8. On Windows you could call `WideCharToMultiByte`, but for a portable parser it is just as easy to write the conversion yourself. Read each 16 bit code unit, check whether it is part of a surrogate pair, combine the pair if so, and then encode the resulting code point as UTF-8. If you want the output to work on any terminal, this is the way to go.

```
static void put_codepoint(uint32_t cp) {
    if (cp < 0x80) {
        putchar((int)cp);
    } else if (cp < 0x800) {
        putchar((int)(0xC0 | (cp >> 6)));
        putchar((int)(0x80 | (cp & 0x3F)));
    } else if (cp < 0x10000) {
        putchar((int)(0xE0 | (cp >> 12)));
        putchar((int)(0x80 | ((cp >> 6) & 0x3F)));
        putchar((int)(0x80 | (cp & 0x3F)));
    } else {
        putchar((int)(0xF0 | (cp >> 18)));
        putchar((int)(0x80 | ((cp >> 12) & 0x3F)));
        putchar((int)(0x80 | ((cp >> 6) & 0x3F)));
        putchar((int)(0x80 | (cp & 0x3F)));
    }
}
```

The one caveat here is the display side. If your terminal is not UTF-8, the bytes you print will appear as garbage, even though the parser is correct. On Windows, run `chcp 65001` before running the parser, or use Windows Terminal, which is UTF-8 by default. On Linux and macOS, UTF-8 is the default in most terminals. If you redirect the output to a file, the file will contain correct UTF-8 and any modern editor will display it properly.

## Reading the extra data blocks

The extra data section is a chain of blocks. Each block starts with a 32 bit size, followed by a 32 bit signature. The size includes the size field and the signature field, so the next block starts at `pos + block_size`. A block size of less than four bytes means the chain has ended, and a block size of exactly zero is the terminal block.

```
while (pos + 4 <= file_size) {
    uint32_t block_size = rd32(data + pos);
    if (block_size < 4) {
        break;
    }
    uint32_t signature = rd32(data + pos + 4);
    /* dispatch on signature */
    pos += block_size;
}
```

The signatures are documented in the spec. The interesting ones for triage are the environment variable block, which contains a target path with environment variables, and the tracker block, which contains the machine name where the shortcut was created. The environment variable block stores two copies of the path, one ANSI and one UTF-16, each at a known offset. The tracker block stores a 16 byte machine identifier at a known offset, and you can print it as ASCII.

```
case 0xA0000001:  /* EnvironmentVariableDataBlock */
    print_ansi(data + pos + 8, 260);
    print_utf16(data + pos + 8 + 260, 520);
    break;

case 0xA0000003:  /* TrackerDataBlock */
    for (int i = 0; i < 16; i++) {
        uint8_t c = data[pos + 16 + i];
        if (c >= 0x20 && c < 0x7F) putchar(c);
    }
    break;
```

The remaining block types can be printed by name and skipped. You do not need to parse them to have a working parser, and most of them carry metadata that is not relevant to understanding what the shortcut does.

## Putting it all together

The main function of a `.lnk` parser follows a very predictable shape. Open the file, read the whole thing into memory, validate that it is at least 76 bytes long, then read the header and print every field. Set the position to `0x4C`. If the target ID list flag is set, call the target ID list reader, which updates the position. If the link info flag is set, call the link info reader, which updates the position. For each of the five string flags that is set, read a string in the fixed order, and update the position. Finally, call the extra data reader, which loops until it reaches the terminal block. At the end, print the total bytes consumed and compare it to the file size. If the two match, you have parsed the entire file correctly. If they do not, you have lost alignment somewhere, and the offset where you ended is a strong hint about which structure you misread.

The only tricky part about the whole thing is the `IsUnicode` handling. Once you have that right, every other structure is just a sequence of length prefixed reads. Read the length, check it against the remaining file size, read that many bytes, advance the position. Do that consistently and you will not get lost.

## A complete minimal parser skeleton

Here is the whole thing in one piece, with the details filled in enough to compile and run.

```
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <time.h>

static uint16_t rd16(const uint8_t *p) {
    return (uint16_t)p[0] | ((uint16_t)p[1] << 8);
}

static uint32_t rd32(const uint8_t *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) |
           ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static uint64_t rd64(const uint8_t *p) {
    return (uint64_t)rd32(p) | ((uint64_t)rd32(p + 4) << 32);
}

int main(int argc, char **argv) {
    if (argc != 2) {
        fprintf(stderr, "Usage: %s <file.lnk>\n", argv[0]);
        return 1;
    }

    FILE *f = fopen(argv[1], "rb");
    if (!f) { perror("fopen"); return 1; }
    fseek(f, 0, SEEK_END);
    long fsize = ftell(f);
    fseek(f, 0, SEEK_SET);

    if (fsize < 0x4C) {
        fprintf(stderr, "File too small\n");
        fclose(f);
        return 1;
    }

    uint8_t *data = malloc((size_t)fsize);
    fread(data, 1, (size_t)fsize, f);
    fclose(f);

    printf("HeaderSize: 0x%08X\n", rd32(data + 0x00));

    uint32_t flags = rd32(data + 0x14);
    int unicode = (flags & (1u << 7)) ? 1 : 0;

    printf("LinkFlags: 0x%08X\n", flags);
    printf("FileAttributes: 0x%08X\n", rd32(data + 0x18));
    printf("CreationTime: 0x%016llX\n",
           (unsigned long long)rd64(data + 0x1C));
    printf("AccessTime: 0x%016llX\n",
           (unsigned long long)rd64(data + 0x24));
    printf("WriteTime: 0x%016llX\n",
           (unsigned long long)rd64(data + 0x2C));
    printf("FileSize: %u\n", rd32(data + 0x34));
    printf("IconIndex: %d\n", (int32_t)rd32(data + 0x38));
    printf("ShowCommand: %u\n", rd32(data + 0x3C));
    printf("Hotkey: 0x%04X\n", rd16(data + 0x40));

    size_t pos = 0x4C;

    if (flags & (1u << 0)) {
        uint16_t idlist_size = rd16(data + pos);
        printf("IDListSize: %u\n", idlist_size);
        pos += 2;
        size_t end = pos + idlist_size;
        while (pos + 2 <= end) {
            uint16_t item_size = rd16(data + pos);
            if (item_size == 0) { pos += 2; break; }
            pos += item_size;
        }
        pos = end;
    }

    if (flags & (1u << 1)) {
        uint32_t li_size = rd32(data + pos);
        uint32_t local_off = rd32(data + pos + 12);
        uint32_t suffix_off = rd32(data + pos + 20);
        if (local_off)
            printf("LocalBasePath: %s\n", (char *)(data + pos + local_off));
        if (suffix_off)
            printf("CommonPathSuffix: %s\n", (char *)(data + pos + suffix_off));
        pos += li_size;
    }

    struct { uint32_t flag; const char *name; } strfields[] = {
        { 1u << 2, "Name" },
        { 1u << 3, "RelativePath" },
        { 1u << 4, "WorkingDir" },
        { 1u << 5, "Arguments" },
        { 1u << 6, "IconLocation" },
    };

    for (size_t i = 0; i < sizeof(strfields) / sizeof(strfields[0]); i++) {
        if (!(flags & strfields[i].flag)) continue;
        uint16_t count = rd16(data + pos);
        pos += 2;
        size_t bytes = (size_t)count * (unicode ? 2 : 1);
        printf("%s (%u chars):\n", strfields[i].name, count);
        /* print the string, UTF-16 if unicode, ANSI otherwise */
        pos += bytes;
    }

    while (pos + 4 <= (size_t)fsize) {
        uint32_t block_size = rd32(data + pos);
        if (block_size < 4) break;
        uint32_t sig = rd32(data + pos + 4);
        printf("ExtraData block: size=%u signature=0x%08X\n", block_size, sig);
        pos += block_size;
    }

    printf("Parsed to offset 0x%04zX of 0x%04lX\n", pos, fsize);
    free(data);
    return 0;
}
```

This skeleton is enough to walk any valid shell link file and print the most important fields. You can extend it with the pretty string printing, the flag decoding, the timestamp formatting, the volume serial number, the tracker machine name, and the full block name table from the spec. Each of those extensions is independent and local to one place in the code, so the parser stays easy to read.

## Building on Windows and on Unix

On Unix and on macOS the command is the usual one.

```
cc -O2 -o lnk_dump lnk_dump.c
```

On Windows with MSVC, `cc` is usually not defined, and `cl` does not accept the same flags. The equivalent command is the following.

```
cl /O2 /Fe:lnk_dump.exe lnk_dump.c
```

You need to run that from a Developer Command Prompt, or after calling `vcvars64.bat`, so that the compiler and the Windows SDK headers and libraries are on the path. The program itself has no Windows dependencies beyond the standard C library, so it compiles the same way on both platforms.

## Common mistakes

The first mistake is forgetting to multiply the string length by two when `IsUnicode` is set. This is the single most common cause of a parser that works for the header and the ID list and then produces nonsense after that. Every string field after the mistake will be shifted by half its length, and the next field will be read from the middle of the previous one.

The second mistake is forgetting that the item size in the ID list includes the two byte length prefix. The payload is `item_size - 2`, not `item_size`. If you get this wrong, every item after the first will be off by two bytes.

The third mistake is following a link info offset without checking the corresponding flag. An offset of zero is not the same as an absent structure. Check the flags first.

The fourth mistake is assuming the file is exactly the size of the sections you know about. The extra data chain may contain blocks you do not recognize, and the correct behavior is to skip them by their size, not to stop. A block size of zero or less than four is the only correct stop condition.

The fifth mistake is using `strlen` on the strings. They are length prefixed and may contain embedded zeros. Use the count.

## What you have at the end

After you follow this article you have a program that reads any shell link file and prints every field the spec defines. You can see the target path, the arguments, the working directory, the icon location, the window size, the hotkey, the timestamps, the volume serial, the machine name from the tracker block, and the raw bytes of the shell namespace path. That is everything a `.lnk` file contains. There is nothing else to parse, because the spec defines the entire binary layout and it does not leave any hidden fields.

With that output in hand, reading a suspicious shortcut becomes straightforward. You look at the target path to see what actually runs, you look at the arguments to see what that target is told to do, you look at the icon location to see what the shortcut pretends to be, and you look at the extra data to see where it was created. Every malicious shortcut you encounter will reveal itself through one or more of those fields, and you will have the exact bytes to prove it.
