/** A synthetic page laid out like MyUCSC's Class Schedule list view, to photograph in tests. Not a real student's schedule. */
export const MYUCSC_HTML = `<!doctype html><html><head><style>
body{font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#333;margin:24px;width:1100px;background:#fff}
h2{font-size:17px;color:#003c6c;margin:28px 0 6px}
table{border-collapse:collapse;width:100%;margin-bottom:8px}
th{background:#e8edf2;text-align:left;padding:7px 8px;font-weight:bold;font-size:14px}
td{padding:7px 8px;border-bottom:1px solid #ddd;vertical-align:top}
.status td{border:none}
</style></head><body>
<h1 style="font-size:20px">My Class Schedule</h1>
<p>Fall 2026 | Undergraduate | University of California, Santa Cruz</p>
<h2>CSE 130 - Principles of Computer Systems Design</h2>
<table class="status"><tr><th>Status</th><th>Units</th><th>Grading</th><th>Grade Deadlines</th></tr><tr><td>Enrolled</td><td>5.00</td><td>Graded</td><td>Deadlines</td></tr></table>
<table><tr><th>Class Nbr</th><th>Section</th><th>Component</th><th>Days &amp; Times</th><th>Room</th><th>Instructor</th><th>Start/End Date</th></tr>
<tr><td>21402</td><td>01</td><td>Lecture</td><td>MoWeFr 9:20AM - 10:25AM</td><td>J Baskin Engr 152</td><td>Staff</td><td>09/24/2026 - 12/04/2026</td></tr>
<tr><td>21403</td><td>01A</td><td>Discussion</td><td>Tu 4:00PM - 5:05PM</td><td>McHenry Lib 1350</td><td>Staff</td><td>09/24/2026 - 12/04/2026</td></tr></table>
<h2>MATH 19A - Calculus for Science, Engineering, and Mathematics</h2>
<table class="status"><tr><th>Status</th><th>Units</th><th>Grading</th><th>Grade Deadlines</th></tr><tr><td>Enrolled</td><td>5.00</td><td>Graded</td><td>Deadlines</td></tr></table>
<table><tr><th>Class Nbr</th><th>Section</th><th>Component</th><th>Days &amp; Times</th><th>Room</th><th>Instructor</th><th>Start/End Date</th></tr>
<tr><td>10811</td><td>01</td><td>Lecture</td><td>MoWeFr 10:40AM - 11:45AM</td><td>Thimann Lecture 003</td><td>Staff</td><td>09/24/2026 - 12/04/2026</td></tr></table>
<h2>PHYS 5A - Introduction to Physics I</h2>
<table class="status"><tr><th>Status</th><th>Units</th><th>Grading</th><th>Grade Deadlines</th></tr><tr><td>Dropped</td><td>5.00</td><td>Graded</td><td>Deadlines</td></tr></table>
<table><tr><th>Class Nbr</th><th>Section</th><th>Component</th><th>Days &amp; Times</th><th>Room</th><th>Instructor</th><th>Start/End Date</th></tr>
<tr><td>30100</td><td>01</td><td>Lecture</td><td>TuTh 1:30PM - 3:05PM</td><td>Earth&amp;Marine B206</td><td>Staff</td><td>09/24/2026 - 12/04/2026</td></tr></table>
</body></html>`

const block = (day: number, top: number, height: number, color: string, ...lines: string[]) =>
  `<div class="block" style="left:${70 + 190 * day}px;top:${top}px;height:${height}px;background:${color}"><b>${lines[0]}</b><br>${lines.slice(1).join('<br>')}</div>`
const lecture = ['CSE 130 Lecture', '9:20 – 10:25am', 'J Baskin Engr 152']
const seminar = ['MATH 19A Lecture', '9:50 – 11:25am', 'Thimann Lecture 003']

/** A synthetic week of a calendar app in dark mode. Only the second reading finds the text in its boxes. */
export const WEEK_HTML = `<!doctype html><html><head><style>
body{font-family:Arial,Helvetica,sans-serif;font-size:16px;color:#e8eaed;margin:0;width:1040px;height:560px;background:#202124;position:relative}
.name{position:absolute;top:20px;width:190px;text-align:center}
.hour{position:absolute;left:10px;font-size:12px}
.block{position:absolute;width:182px;box-sizing:border-box;padding:4px 6px;border-radius:5px;color:#fff;line-height:1.35}
</style></head><body>
${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((name, i) => `<div class="name" style="left:${70 + 190 * i}px">${name}</div>`).join('')}
${['9 AM', '10 AM', '11 AM', '12 PM', '1 PM'].map((hour, i) => `<div class="hour" style="top:${70 + 90 * i}px">${hour}</div>`).join('')}
${[0, 2, 4].map((day) => block(day, 105, 98, '#7986cb', ...lecture)).join('')}
${[1, 3].map((day) => block(day, 150, 140, '#33b679', ...seminar)).join('')}
${block(2, 430, 100, '#e67c73', 'CSE 130 Laboratory', '1 – 3pm', 'McHenry Lib 1350')}
</body></html>`
