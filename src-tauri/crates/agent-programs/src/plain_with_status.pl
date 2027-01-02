#!/usr/bin/perl
# A stand-in for an agent that says how it stands by OSC 7501. Its drawing and its words are made up.
use strict;
use warnings;
$| = 1;
sub says { print "\e]7501;$_[0]\e\\" }
print "given=[$_]\n" for @ARGV;
system 'stty', '-echo', '-icanon', 'min', '0', 'time', '20';
print "\e]7501;?\e\\";
my ($reply, $part) = ('', '');
$reply .= $part while $reply !~ /\e\\/ && sysread STDIN, $part, 256;
print $reply =~ /^\e\]7501;\?[^\a\e]*\e\\/ ? "understood\n" : "nobody answered\n";
system 'stty', 'icanon', 'echo';
says('state=working') if @ARGV && $ARGV[-1] !~ /^(--continue$|ses_|[0-9a-f]{8}-)/;
print "> ";
while (my $line = <STDIN>) {
    chomp $line;
    exit $1 if $line =~ /^quit (\d+)/;
    says($line) if $line =~ /=/;
    print "said $line\n> ";
}
