#!/usr/bin/env node
# A stand-in for Claude Code with an input line. Its drawing is made up, but for how a long message is cut
# to the height of the terminal, which was measured with 2.1.358. What it does with a paste, a Return and an Escape follows the measured table in
# docs/research/2026-12-25-chat-over-the-real-claude-code.md. It calls nobody.
#
# A test writes words into $HOME/does, and reads in $HOME/did what a key did.
use strict; use utf8; use JSON::PP; use IPC::Open2; use Encode; use Time::HiRes qw(sleep clock_gettime CLOCK_MONOTONIC);
$| = 1; binmode(STDOUT, ":utf8");
if ("@ARGV" =~ /--version/) { print "2.1.358 (Claude Code)\n"; exit 0 }
my ($settings) = map { /^--settings=(.*)/s ? $1 : () } @ARGV;
open(my $file, "<", $settings) or die;
my $hooks = decode_json(join "", <$file>)->{hooks};
my ($line, $shows, $busy, $ghost, $pastes, @queue, @said) = ("", "line", 0, "Try something", 0);
my ($loses, $deaf, $slow, $late, $cuts, $opens, $offers) = ("", 0, 0, 0, 0, 0, "files");
# Files are offered for a last word that begins with @, and with "always" for any other as well.
sub offered { $offers eq "always" || $line =~ /(^|\s)@\S*$/ }
# So many rows of the message are drawn, and how many more there are stands in the rule above them.
sub height { my ($rows) = split / /, `stty size`; my $most = int($rows / 2) - 5; $most < 3 ? 3 : $most }
my ($height, $resized, $goes_on) = (0, 0, 0); $SIG{WINCH} = sub { $resized = 1 };
sub did { open(my $log, ">>:utf8", "$ENV{HOME}/did"); print $log "$_[0]\n"; close $log }
sub hook {
  my ($name, %fields) = @_;
  return if $loses eq $name;
  my $hook = $hooks->{$name}[0]{hooks}[0];
  my $pid = open2(my $out, my $in, $hook->{command}, @{$hook->{args}});
  print $in encode_json({ hook_event_name => $name, %fields }); close $in;
  return if $name eq "PermissionRequest";
  waitpid($pid, 0);
}
sub draw {
  print "\e[?25l\e[2J\e[H";
  print "$_\r\n" for @said;
  if ($shows eq "trust") { print "─" x 80, "\r\n Do you trust this folder?\r\n\r\n ❯ 1. No, exit\r\n   2. Yes\r\n"; return }
  if ($shows eq "menu") { print "─" x 80, "\r\n Select model\r\n\r\n ❯ 1. Default\r\n   2. Other\r\n\r\n Enter to confirm\r\n"; return }
  if ($shows eq "choices") { print "─" x 80, "\r\n Go on?\r\n\r\n ❯ Yes\r\n   No, keep it\r\n"; return }
  if ($shows eq "new look") { print "╔", "═" x 70, "╗\r\n║ $line\r\n╚", "═" x 70, "╝\r\n"; return }
  my $cursor = length $line ? "\e[7m \e[27m" : "\e[7mT\e[27m\e[2mry something\e[22m";
  my ($drawn, $col) = ("", 2);
  for my $letter (split //, $line) {
    my $wide = $letter =~ /[\x{1100}-\x{ffdc}]/ ? 2 : 1;
    if ($letter eq "\r" || $col + $wide > 78) { $drawn .= "\r\n  "; $col = 2; next if $letter eq "\r" }
    $drawn .= $letter; $col += $wide;
  }
  print "  /model  Switch model\r\n  /mode  Another\r\n" if $line =~ m{^/};
  my @rows = split /\r\n/, "❯\x{a0}$drawn$cursor";
  my $hidden = @rows > $height ? @rows - $height : 0;
  my $more = $hidden ? "─── ↑ $hidden more " : "";
  print $more, "─" x (80 - length $more), "\r\n", join("\r\n", @rows[$hidden .. $#rows]), "\r\n", "─" x 80, "\r\n  \e[2m? for shortcuts\e[22m\r\n";
  print "  + src/app.js\r\n  + src/lib.js\r\n" if length $line && offered();
}
sub enter {
  sleep 0.7 if $late;
  my $text = $line; $line = "";
  if ($text =~ m{^/model}) { $shows = "menu"; did("opened a menu"); return }
  $text =~ s/\r/\n/g; $text =~ s/\s+$//; did("entered $text"); open(my $mark, ">", "$ENV{HOME}/entered"); push @said, "❯ $text";
  if (!$busy && $text =~ /WORKS/) { $busy = 1 }
  hook("UserPromptSubmit", prompt => $text);
  hook("Stop", last_assistant_message => "", background_tasks => []) unless $busy;
}
sub does {
  my ($word) = @_;
  if ($word =~ /^(line|menu|trust|choices|new look)$/) { $shows = $1; }
  elsif ($word =~ /^loses (.*)/) { $loses = $1 }
  elsif ($word eq "deaf") { $deaf = 1 }
  elsif ($word eq "takes no pastes") { print "\e[?2004l" }
  elsif ($word eq "cuts a paste") { $cuts = 1 }
  elsif ($word eq "opens a menu behind words") { $opens = 1 }
  elsif ($word eq "offers files always") { $offers = "always" }
  elsif ($word eq "slow") { $slow = 1 }
  elsif ($word eq "keeps entered words a while") { $late = 1 }
  elsif ($word eq "goes on drawing") { $goes_on = 1 }
  elsif ($word eq "asks") { $shows = "menu"; hook("PermissionRequest", tool_name => "Bash", tool_input => { command => "one" }) }
  elsif ($word eq "starts") { $shows = "line"; hook("SessionStart", source => "startup") }
  elsif ($word eq "finishes") { $busy = 0; hook("Stop", last_assistant_message => "", background_tasks => []) }
  elsif ($word eq "clears") { $line = "" }
  elsif ($word eq "forgets") { @said = () }
  elsif ($word =~ /^says (.*)/) { push @said, $1 }
  elsif ($word eq "goes on with the next") {
    hook("Stop", last_assistant_message => "", background_tasks => []);
    hook("UserPromptSubmit", prompt => "the next"); sleep 0.1; $shows = "line";
  }
  elsif ($word eq "leaves") { exit 0 }
  did($word);
}
system("stty raw -echo"); $height = height(); print "\e[?2004h"; does("starts") unless -e "$ENV{HOME}/waits"; draw();
my $held = "";
while (1) {
  if (open(my $told, "<:utf8", "$ENV{HOME}/does")) { my @words = <$told>; close $told; unlink "$ENV{HOME}/does"; for (@words) { chomp; does($_) } draw() }
  if ($resized) { $resized = 0; $height = height(); did("draws $height rows"); draw() }
  # As beside a turn that runs. The title is no part of the screen.
  print "\e]0;working\a" x 40 if $goes_on;
  my $ready = ""; vec($ready, 0, 1) = 1;
  next unless select($ready, undef, undef, 0.01) > 0;
  sysread(STDIN, my $more, 65536) or exit 0; $held .= $more;
  while (length $held) {
    if ($held =~ s/^\e\[200~(.*?)\e\[201~//s) {
      my $text = decode("UTF-8", $1);
      if ($shows eq "line" || $shows eq "new look") {
        $pastes++; open(my $mark, ">", "$ENV{HOME}/pasted"); my @lines = split /\r/, $text;
        sleep 0.2 if $slow;
        $text = substr($text, 3) if $cuts;
        $line .= length $text > 800 || @lines > 3 ? "[Pasted text #$pastes +" . @lines . " lines]" : $text;
        if ($opens) {
          my $before = clock_gettime(CLOCK_MONOTONIC);
          draw(); sleep 0.025; $shows = "menu"; draw();
          did(sprintf "a menu within %d us", 1 + 1e6 * (clock_gettime(CLOCK_MONOTONIC) - $before));
        }
      } else { did("dropped a paste") }
    }
    elsif ($held =~ /^\e\[200~/) { last }
    elsif ($held =~ s/^\e\[[IO]//) { }
    elsif ($held =~ s/^\e\[A//) { $line = "earlier words" if $shows eq "line" }
    elsif ($held =~ s/^\e\[[BCD]//) { }
    elsif ($held =~ s/^\e//) {
      did("escape"); open(my $mark, ">", "$ENV{HOME}/escaped");
      if ($shows ne "line") { $shows = "line"; hook("Interrupt") if $busy; $busy = 0 }
      elsif ($busy) { $busy = 0; hook("Interrupt") }
    }
    elsif ($held =~ s/^\r//) {
      if ($shows ne "line") { did("chose in the $shows"); $shows = "line" }
      elsif ($deaf) { did("a return was lost") }
      elsif (length $line && offered()) { did("chose a file") }
      elsif (length $line) { enter() }
    }
    elsif ($held =~ s/^\x7f//) { chop $line }
    elsif ($held =~ s/^([\x00-\x7f]|[\xc0-\xff][\x80-\xbf]+)//s) { $line .= decode("UTF-8", $1) if $shows eq "line" }
    else { last }
  }
  draw();
}
