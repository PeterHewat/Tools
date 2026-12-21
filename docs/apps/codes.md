# Codes

QR codes for links, Wi-Fi, contacts, events and more, with your colours, shapes, logo and frame,
plus Code 128, EAN-13 and UPC-A barcodes.

Codes are made in the browser and never sent anywhere. They are static: once printed, what they
hold does not change.

A code can hold a link (`https://` is added when it is missing, before `example.com:8080` too), plain text, an email, a call, an
SMS, a WhatsApp chat, Wi-Fi credentials, a vCard contact or a calendar event in the local time
zone, its start and end each a date (`YYYY-MM-DD`) and a time on the 24-hour clock (an end time
alone is on the start's date; with no end, the event lasts an hour; one that cannot be read is said).
A phone number may be written +44 (0)20 …: the 0 in brackets is left out, as it is when dialled from
abroad. A barcode is Code 128
(printable ASCII, up to 80 characters), EAN-13 or UPC-A. Enter one digit less and the check digit
is calculated; enter all of them and it is checked. A Wi-Fi password is readable by anyone who
scans the code. The trash button empties the fields of the type on show, and Undo puts them back
until something is typed. [Magnet](magnet.md) opens Codes on a magnet link, as plain text, so a phone's
torrent client can scan it.

Digits alone, or capitals with digits and a few signs, are written in QR's compact modes, so the
code has fewer and larger modules. Other ASCII is written as plain bytes; only text beyond ASCII is
marked as UTF-8, a mark some older scanners do not read.

Colours, shapes, a logo and a frame change how a QR code looks. A barcode takes the colours only.
Every colour has an opacity; a background at 0% is transparent. A logo can cover the middle, with
error correction raised so the code can still scan. **Reset design** goes back to a plain code, with Undo until the design
is changed again. Download is SVG or PNG at about 512, 1024 or
2048 pixels wide, with the clear border scanners need. Colours that may not scan show a warning; the
example a new tab opens on has none.

## Later

None yet.
