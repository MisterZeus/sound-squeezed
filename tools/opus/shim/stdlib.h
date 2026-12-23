#pragma once
#include <stddef.h>
void *malloc(size_t), *calloc(size_t, size_t), *realloc(void *, size_t);
void free(void *);
_Noreturn void abort(void);
#define abs __builtin_abs
