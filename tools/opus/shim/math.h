// Just enough of math.h for Opus. The slow ones come from the browser's Math.
#pragma once
#define sqrt __builtin_sqrt
#define sqrtf __builtin_sqrtf
#define floor __builtin_floor
#define floorf __builtin_floorf
#define ceil __builtin_ceil
#define fabs __builtin_fabs
#define fabsf __builtin_fabsf
#define rint __builtin_rint
#define rintf __builtin_rintf
double sin(double), cos(double), tan(double), acos(double), atan(double), atan2(double, double);
double exp(double), log(double), log10(double), pow(double, double), tanh(double);
#define isnan __builtin_isnan
static inline long lrint(double x) { return (long)__builtin_rint(x); }
static inline long lrintf(float x) { return (long)__builtin_rintf(x); }
#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif
