#!/usr/bin/env node
use strict; use JSON::PP; use IPC::Open2; use POSIX qw(strftime); use File::Path qw(make_path); use Cwd qw(getcwd); use Time::HiRes qw(sleep gettimeofday); $| = 1;
if (($ARGV[0] // "") eq "--version") { print "codex-cli 0.180.0\n"; exit 0 }
if (($ARGV[0] // "") eq "login") { print "Logged in using ChatGPT\n"; exit 0 }
my $home = $ENV{HOME}; my $json = JSON::PP->new->canonical;
sub held { my ($file) = @_; open(my $in, "<", "$home/$file") or return undef; local $/; <$in> }
sub note { my ($name, $text) = @_; open(my $out, ">", "$home/writing") or die; print $out $text; close $out; rename "$home/writing", "$home/$name" }
my %config; for (@ARGV) { next unless /^--config=(\w+)=(.*)/s; my ($name, $value) = ($1, $2);
  $value =~ s/("(?:[^"\\]|\\.)*")|=/defined $1 ? $1 : ":"/ge; $config{$name} = JSON::PP->new->utf8->allow_nonref->decode($value) }
note("seen", $json->encode({ args => [@ARGV], env => {%ENV}, config => \%config }));
if (grep { $_ eq "resume" } @ARGV and -e "$home/forgot") { print "No saved session found\n"; exit 1 }
my $hooks = $config{hooks} || {}; my $asked = $json->encode($hooks); my $runs = %$hooks && (held("trusted") // "") eq $asked;
if (%$hooks && !$runs) {
  print "\e[2J\e[H  Hooks need review\r\n  8 hooks are new or changed.\r\n\r\n\xe2\x80\xba 1. Review hooks\r\n  2. Trust all and continue\r\n  3. Continue without trusting (hooks won't run)\r\n\r\n  enter confirm \xc2\xb7 esc skip\r\n";
  note("asks", ""); sleep 0.01 until -e "$home/answers";
  if (held("answers") eq "trust") { note("trusted", $asked); $runs = 1 }
}
print "\e[2J\e[H\xe2\x80\xba \e[2mAsk Codex to do anything\e[22m\r\n\r\n  \e[2mdefault \xc2\xb7 /work\e[22m\r\n";
my $session = "0199a2f3-0000-7000-8000-000000000001"; my $day = "$home/.codex/sessions/2026/12/27"; make_path($day);
my $file = "$day/rollout-2026-12-27T10-00-00-$session.jsonl"; my $wire = JSON::PP->new->utf8;
sub keep { my ($line) = @_; my ($seconds, $micros) = gettimeofday;
  $line->{timestamp} //= strftime("%Y-%m-%dT%H:%M:%S", gmtime $seconds) . sprintf(".%03dZ", $micros / 1000);
  open(my $out, ">>", $file) or die; print $out $wire->encode($line) . "\n"; close $out }
keep({ type => "session_meta", payload => { id => $session, session_id => $session, cwd => getcwd(), source => "cli" } });
my $n = 0; for my $line ($runs ? split(/\n/, held("reports") // "") : ()) {
  my $told = $wire->decode($line);
  if ($told->{waits_for}) { sleep 0.01 until -e "$home/$told->{waits_for}"; next }
  if ($told->{keeps}) { keep($told->{keeps}); next }
  if (delete $told->{beside}) { next if fork; $told->{transcript_path} = $file;
    my $pid = open2(my $out, my $in, $ENV{SHELL}, "-lc", $hooks->{$told->{hook_event_name}}[0]{hooks}[0]{command});
    print $in $wire->encode($told); close $in; my $said = join "", <$out>; waitpid($pid, 0);
    open(my $answer, ">", "$home/answer-beside.new"); print $answer $said; close $answer; rename "$home/answer-beside.new", "$home/answer-beside"; POSIX::_exit(0) }
  $told->{transcript_path} = $file; my $report = $wire->encode($told);
  my $hook = $hooks->{$told->{hook_event_name}}[0]{hooks}[0];
  my $pid = open2(my $out, my $in, $ENV{SHELL}, "-lc", $hook->{command});
  print $in $report; close $in; my $said = join "", <$out>; waitpid($pid, 0); note("answer-" . $n++, $said);
}
draws_a_line() if -e "$home/draws";
note("ready", ""); sleep 0.01 until -e "$home/leave"; exit(held("leave") || 0);

# The drawing is that of Codex's own snapshots, and a key does what `bottom_pane/mod.rs` and `chat_composer.rs` say.
sub draws_a_line {
  my ($line, $shows, $turn, $offers, $mode, $sign) = ("", "line", "", "yes", "", "\xe2\x80\xba"); my @said; my $turns = 1;
  my $did = sub { open(my $log, ">>", "$home/did") or die; print $log "$_[0]\n"; close $log };
  my $hook = sub { my ($name, %fields) = @_;
    my $told = $wire->encode({ hook_event_name => $name, session_id => $session, transcript_path => $file, cwd => "/work", model => "gpt-5.6", %fields });
    my $pid = open2(my $out, my $in, $ENV{SHELL}, "-lc", $hooks->{$name}[0]{hooks}[0]{command});
    print $in $told; close $in; my $said = join "", <$out>; waitpid($pid, 0); return $said };
  my $offered = sub { $offers eq "yes" && $line =~ /(^|\s)[\@\$]\S*$/ };
  my $draw = sub {
    print "\e[?25l\e[2J\e[H"; print "$_\r\n" for @said;
    if ($shows eq "question") { print "\r\n  Would you like to run the following command?\r\n\r\n  \$ ls\r\n\r\n\e[7m$sign 1. Yes, proceed (y)\e[27m\r\n  3. No, and tell Codex what to do differently (esc)\r\n\r\n  Press enter to confirm or esc to cancel\r\n"; return }
    print "\xe2\x80\xa2 Working (0s \xe2\x80\xa2 esc to interrupt)\r\n" if $turn;
    print "\r\n$sign Google Calendar  [Skill] Find\r\n\r\n  enter insert \xc2\xb7 esc close\r\n" if $offered->();
    my $drawn = $line; $drawn =~ s/\r/\r\n  /g;
    print "\r\n$sign ", (length $line ? $drawn : "\e[2mAsk Codex to do anything\e[22m"), "\r\n\r\n  \e[2mdefault \xc2\xb7 /work $mode\e[22m\r\n" };
  my $enter = sub { my $text = $line; $line = "";
    $text =~ s/\[Pasted Content \d+ chars\]/held("pasted")/e; $text =~ s/\r/\n/g; $text =~ s/\s+$//;
    $did->("entered " . substr($text, 0, 60)); push @said, "$sign " . substr($text, 0, 40);
    return if $text =~ m{^/};
    my $is_new = !$turn; $turn = "l" . $turns++ if $is_new;
    $hook->("UserPromptSubmit", prompt => Encode::decode("UTF-8", $text), turn_id => $turn);
    if ($text !~ /WORKS/ && $is_new) { $hook->("Stop", last_assistant_message => "", turn_id => $turn); $turn = "" } };
  require Encode; system("stty raw -echo"); print "\e[?2004h"; $draw->(); note("draws-now", "");
  my $held = "";
  while (!-e "$home/leave") {
    if (-e "$home/does") { my $word = held("does"); unlink "$home/does";
      if ($word eq "question") { $shows = "question" } elsif ($word eq "line") { $shows = "line" }
      elsif ($word eq "vi") { $mode = "INSERT" }
      elsif ($word eq "finishes") { $hook->("Stop", last_assistant_message => "", turn_id => $turn); $turn = "" }
      $draw->(); $did->($word) }
    my $ready = ""; vec($ready, 0, 1) = 1; next unless select($ready, undef, undef, 0.01);
    sysread(STDIN, my $more, 65536) or last; $held .= $more;
    while (length $held) {
      if ($held =~ s/^\e\[200~(.*?)\e\[201~//s) { my $text = $1; my $long = length Encode::decode("UTF-8", $text);
        if ($shows ne "line") { $did->("dropped a paste") }
        elsif ($long > 1000) { note("pasted", $text); $line .= "[Pasted Content $long chars]" } else { $line .= $text } }
      elsif ($held =~ /^\e\[200~/) { last }
      elsif ($held =~ s/^\e\[[IOABCD]//) { }
      elsif ($held =~ s/^\e//) {
        if ($shows ne "line") { $did->("refused by a key"); $shows = "line" }
        elsif ($offered->()) { $did->("closed a list"); $offers = "no" }
        elsif ($mode eq "INSERT") { $did->("left a mode"); $mode = "NORMAL" }
        elsif ($turn) { $did->("stopped"); my $was = $turn; $turn = ""; $hook->("Interrupt", turn_id => $was) }
        else { $did->("an escape at rest") } }
      elsif ($held =~ s/^\r//) {
        if ($shows ne "line") { $did->("chose in the $shows"); $shows = "line" }
        elsif ($offered->()) { $did->("chose what was offered") } elsif (length $line) { $enter->() } }
      elsif ($held =~ s/^(.)//s) { $line .= $1 if $shows eq "line" }
    }
    $draw->();
  }
}
