# Sync scenarios

Every case that the sync must handle, from [README.md](README.md). Each one becomes at least one test,
named by its number, in the step that is written next to its group. X, Y and Z are different contents,
"—" is no file, and "last" is the last synced state of the device.

After each scenario, unless it says otherwise: all devices and the server have the same files, a second
sync does nothing, and no added or changed text of a note is lost.

## A. One side changed (2.2c)

| # | Last | Local | Server | Result |
| --- | --- | --- | --- | --- |
| A1 | X | X | X | Nothing |
| A2 | X | X | Y | Download |
| A3 | X | Y | X | Upload |
| A4 | — | X | — | Upload a new file |
| A5 | — | — | X | Download a new file |
| A6 | X | X | deleted | Delete here |
| A7 | X | — | X | Delete on the server |
| A8 | X | Y | Y | The same edit on both sides: only the last synced state changes |
| A9 | — | X | X | The same new file on both sides: the same |
| A10 | X | — | deleted | Deleted on both sides: the same |
| A11 | deleted | X | deleted | A file created again after its deletion: upload |
| A12 | X | X, new modification time | X | Nothing is uploaded |
| A13 | X | empty file | X | Upload: an empty file is not a deleted one |

## B. Both sides changed (2.2d)

| # | Last | Local | Server | Result |
| --- | --- | --- | --- | --- |
| B1 | X | Y | Z, a note, other lines | Merge, both edits stay |
| B2 | X | Y | Z, a note, the same line, other words | One line with both edits |
| B2a | X | Y | Z, a note, the same words | Both lines, the server one first |
| B2b | X | a line is changed | the line is deleted, and the other way round | The changed line stays |
| B2c | X | Y | Z, random edits of a note | Every added or changed word is in the result |
| B3 | X | empty | Z, a note | The side that is not empty wins, and the other way round |
| B4 | — | Y | Z, a note | Equal lines once, all different lines are kept |
| B5 | — | a fresh daily note from the template | The same note, already filled | The filled text stays, with an extra line for each changed template line |
| B6 | X | Y | Z, settings, other keys | Both changes stay |
| B6a | X | Y | Z, settings, the same key | The server value |
| B6b | X | a key is changed | the key is removed, and the other way round | The changed value stays |
| B6c | X | a key is removed | the key is not changed, and the other way round | Removed |
| B6d | — | Y | Z, settings | The keys of both, the server value for a key that differs |
| B6e | X | an item is added | another item is added or removed, a list | Both changes |
| B6f | X | Y | Z, one of them is not valid JSON | Both files stay, as in B7 |
| B7 | X | Y | Z, any other file | The server file, and the local one as `… (Conflicted copy)` on all devices |
| B7a | X | Y | Z, `.txt` or `.csv` | Merged like a note |
| B7b | — | Y | Z, any other file | The same as B7 |
| B8 | X | — | Z | Edited there, deleted here: the file comes back |
| B9 | X | Y | deleted | Edited here, deleted there: the file comes back on the server |
| B10 | X | Y | newer than what the device knows | `409`: get the change, merge, upload again |
| B11 | X | Y | changes again during the repeat | It repeats until it succeeds, and no edit is lost |
| B12 | X | Y on two offline devices, in both orders of connection | X | The second one merges |
| B13 | X | invalid text (not UTF-8) in a `.md` file | Z | Both files stay, as in B7 |

What the device reports to the server with the upload (the device in 2.2d, the log and the alert in 3.3):

| # | Case | Result |
| --- | --- | --- |
| B14 | Both versions of a line stay (B2a, B4, B5) | Reported with the number of lines: a log line and an alert |
| B15 | A conflicted copy (B7, F6, F7) | Reported: a log line and an alert |
| B16 | All edits are joined (B1, B2), a changed line stays (B2b), or both sides only added lines in the same place | Logged as a merge, no alert |
| B17 | The same setting changed on both sides (B6a) | Logged with the key, without the values, no alert |
| B18 | The upload of the result gets `409` and is repeated, or its answer is lost | One report, not two |
| B19 | No log line has text of a file, and the alert has no paths | |

## C. First sync of a device (2.2d)

The device has no last synced state.

| # | Local | Server | Result |
| --- | --- | --- | --- |
| C1 | empty vault | full | Download everything |
| C2 | full | empty | Upload everything |
| C3 | X | X | Nothing is sent |
| C4 | Y, older | Z | The server version, for every type of file |
| C5 | Y, newer | Z | The local version, for every type of file except settings: no merge, no copy |
| C5a | Y, newer, in `.obsidian/` | Z | The server version |
| C6 | Y | deleted | The local version is uploaded |
| C7 | the first sync stops halfway | | The next one is still a first sync, and it finishes |

## D. The server lost data (2.2e)

The state ID is new, and the device knows the old one.

| # | Last | Local | Server | Result |
| --- | --- | --- | --- | --- |
| D1 | X | X | — | Upload. **It is never deleted here** |
| D2 | X | Y | — | Upload Y |
| D3 | X | — | — | Forget the path |
| D4 | X | — | X | Download: a file is not deleted after a loss |
| D5 | X | X | X | Nothing is sent, the new version is stored |
| D6 | X | X | Y, a note, newer or older | Merge without X: all lines of both stay |
| D7 | X | X | Y, any other file | Both files stay, as in B7 |
| D8 | X | Y, also when its time is older | X | Upload Y |
| D9 | X | Y | Z, a note | Merge without X: all lines of both stay |
| D10 | X | X | deleted | Delete here: the server has a record of the deletion |
| D11 | X | Y | deleted | Upload Y: a change wins over a deletion |
| D12 | — | — | X | Download |

Whole stories, each with several devices:

| # | Story | Result |
| --- | --- | --- |
| D13 | Everything is lost. The device with the newest files connects first, then an old one | The newest text on both, and old lines can come back |
| D14 | The same, but the old device connects first | The same |
| D15 | One file is lost | Any device brings it back, and nothing else is sent |
| D16 | A lost file is on no device | It stays lost, and nothing else changes |
| D17 | A write for the old state arrives, and its version number also exists in the new state | `409`, nothing is overwritten |
| D18 | Everything is lost again while a device refills the server | All files are there at the end |
| D19 | A file was deleted before the loss, and an offline device still has it | The file comes back. Accepted: the server has no record of the deletion |
| D20 | The new state already has a higher version than the one that the device knows | The device still gets every path |
| D21 | As D14, and the old device also has an edit that it has not sent | The edits of both devices stay |
| D22 | After the loss, a device creates another file at the path of a lost one, syncs it and deletes it. Then a device with the old file connects | The old file is deleted too, by D10. Not solved, because it is very rare |

## E. Moves (2.2f)

A move is a delete and a create.

| # | Case | Result |
| --- | --- | --- |
| E1 | A file is moved | Uploaded at the new path, deleted at the old one |
| E2 | A file is moved and edited | Uploaded at the new path, deleted at the old one |
| E3 | Moved here, edited there | The moved file stays, and the edited one comes back at the old path |
| E4 | Moved to different paths on two devices | Both paths stay |
| E5 | A folder with files is moved | All files move, the old folder is deleted |
| E6 | Two files swap their paths | Both have the right contents |
| E7 | Only the letter case of the name of a file or a folder changes | Only the new name stays |
| E8 | The connection is lost between the create and the delete | The delete is sent later, no contents are lost |
| E9 | The file cannot be saved at its new path (2.2c) | It stays at the old path, with its folder, until it can. Other files sync |

## F. Folders (2.2c, conflicts in 2.2d)

| # | Case | Result |
| --- | --- | --- |
| F1 | An empty folder is created or deleted | The same on the other side |
| F2 | A new file in new nested folders | The folders are created first |
| F3 | A folder with files is deleted | The files are deleted first, then the folder |
| F4 | A folder is deleted there, a new file is in it here | The folder and the new file stay |
| F5 | A folder on both sides | Nothing |
| F6 | A local file, a folder on the server | The local file becomes `… (Conflicted copy)` |
| F7 | A local folder, a file on the server | The server file is saved as `… (Conflicted copy)` |
| F8 | B7, F6 or F7 when the name of the copy is taken | The next free name |

## G. Interrupted work (2.2f)

| # | Case | Result |
| --- | --- | --- |
| G1 | No connection | Edits stay on the device and are sent later |
| G2 | The answer to an upload is lost, but the server saved it | The next sync sees equal contents, no second version |
| G3 | The same with a deletion | The same |
| G4 | The app closes after some of the changes | The next sync asks from the last handled change |
| G5 | The app closes after a download, before the last synced state is stored | Equal contents, no conflict |
| G6 | The user edits a file while its new version arrives | The edit is not overwritten: the file is compared again |
| G7 | The user edits a file while it is uploaded | The new edit goes with the next upload |
| G8 | The user creates a file at a path where a download arrives | Not overwritten: conflict rules |
| G9 | The server replaces a file between the list and the download of its contents | It is reported, and the next sync gets the newest version |
| G10 | One file always fails, for example a name that Android forbids | It is reported, all others sync, and the failed one is tried again next time |
| G11 | The clock of a device is wrong | Only the first sync of a device compares times, so only there the older file can win. The devices stay equal |
| G12 | The answer to a change is lost, and the user undoes the change before the next sync | The undo is sent. A restored file is not deleted again |
| G13 | The upload of a new file fails or its answer is lost, and the user deletes the file. The server has an equal one | The file comes back, because it can be from another device. If a folder is here now, the file becomes `… (Conflicted copy)` |

## H. The disk of the server differs from the index (3.1)

| # | Case | Result |
| --- | --- | --- |
| H1 | No difference | No new state ID, no log line |
| H2 | One file is missing | Logged, its row is removed from the index, a new state ID. The next checks do not report it again |
| H3 | Many files or all are missing | The same, and one new state ID for all |
| H4 | The hash is different | The file on the disk stays and gets a new version. Logged with both hashes and both times |
| H5 | The same size and time, but other contents | Found, because contents are compared |
| H6 | A file that is not in the index | Logged and accepted as new |
| H7 | An error while reading the disk | Nothing changes, the check fails and is reported |
| H8 | A difference found by a normal read | The same as in the full check |
| H9 | The store writes a file during the check | No false difference |
| H10 | The service stopped after a write to the disk, before the index | Accepted as H4 or H6 |
| H11 | The service stopped after a deletion in the index, before the disk | The file is accepted as new: the deletion is undone |
| H12 | A deleted path has a file, also with the same contents | Accepted as a new file |
| H13 | The index is empty or missing, the disk is full | Every file is added, a new state ID |
| H14 | While `ob` runs, a file disappears | Not possible any more: `ob` is removed |
| H15 | While `ob` runs, a file is missing at start | Not possible any more: `ob` is removed |
| H16 | A device uploads a lost file | Accepted as a new file |
| H17 | No log line or alert has contents of a file, and the alert has no paths | |
