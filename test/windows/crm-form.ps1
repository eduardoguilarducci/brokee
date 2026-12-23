# A small desktop "CRM" for the Windows test. Every real effect goes to the log.
param([string]$Log)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$f = New-Object Windows.Forms.Form
$f.Text = 'BayDesk test'; $f.Width = 520; $f.Height = 420; $f.StartPosition = 'CenterScreen'; $f.TopMost = $true
function Add($type, $text, $y, $x = 20) {
  $c = New-Object "Windows.Forms.$type"; $c.Text = $text; $c.Left = $x; $c.Top = $y; $c.Width = 200; $f.Controls.Add($c); $c
}
$null = Add Label 'Phone' 20
$phone = Add TextBox '' 45
$look = Add Button 'Look up' 80
$null = Add Label 'Password' 125
$pass = Add TextBox '' 150; $pass.UseSystemPasswordChar = $true
$rates = Add Button 'Get rates' 190
$save = Add Button 'Save quote' 230
$look.Add_Click({ Add-Content $Log "lookup:$($phone.Text)" })
$rates.Add_Click({ Add-Content $Log 'rates' })
$save.Add_Click({ Add-Content $Log 'saved'; $phone.Text = ''; $pass.Text = '' })
[void]$f.ShowDialog()
