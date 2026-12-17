#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
static int depth(int n) { volatile char buf[256]; buf[0] = 1; return n == 0 ? 0 : depth(n - 1) + buf[0]; }
int main(void) {
  char cmd[32];
  if (scanf("%31s", cmd) != 1) { puts("no input"); return 0; }
  if (!strcmp(cmd, "sum")) { long long s = 0, x; while (scanf("%lld", &x) == 1) s += x; printf("%lld\n", s); return 0; }
  if (!strcmp(cmd, "utf8")) { printf("こんにちは %d%%\n", 100); return 0; }
  if (!strcmp(cmd, "exit3")) { printf("before\n"); fprintf(stderr, "bad thing\n"); exit(3); }
  if (!strcmp(cmd, "abort")) { printf("partial\n"); fflush(stdout); abort(); }
  if (!strcmp(cmd, "div")) { volatile int z = 0, a = 100; printf("%d\n", a / z); return 0; }
  if (!strcmp(cmd, "deep")) { printf("%d\n", depth(10000)); return 0; }
  if (!strcmp(cmd, "overflow")) { printf("%d\n", depth(100000000)); return 0; }
  if (!strcmp(cmd, "big")) { for (int i = 0; i < 100000; i++) printf("line %d\n", i); return 0; }
  if (!strcmp(cmd, "time")) { printf("%d\n", time(NULL) > 1700000000); return 0; }
  if (!strcmp(cmd, "file")) { FILE *f = fopen("x.txt", "r"); printf("%s\n", f ? "opened" : "null"); return 0; }
  if (!strcmp(cmd, "ret")) return 7;
  return 0;
}
