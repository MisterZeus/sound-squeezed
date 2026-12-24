/* What the page calls. One encoder, one decoder, and Opus's own transform. */
#include <stddef.h>
#include "opus.h"
#include "opus_private.h"
#include "modes.h"
#include "mdct.h"
#include "trace.h"

#define API(name) __attribute__((export_name(#name)))
#define ROOM 60000

Trace trace;
Speech speech;
int nofill, nocut;

static _Alignas(16) unsigned char encoder[ROOM], decoder[ROOM];
static float sound[5760 * 2];
static unsigned char packet[4000];
static OpusEncoder *const enc = (OpusEncoder *)encoder;
static OpusDecoder *const dec = (OpusDecoder *)decoder;

API(sound) float *sound_(void) { return sound; }
API(packet) unsigned char *packet_(void) { return packet; }
API(trace) Trace *trace_(void) { return &trace; }
API(speech) Speech *speech_(void) { return &speech; }

/* mode: 0 Opus chooses, 1 speech (SILK), 2 music (CELT), 3 both (hybrid). Returns the delay in
   samples, or a negative error. With 2 channels, samples in `sound` take turns: left, right. whole: never cut a slice into short pieces. */
API(start) int start(int bitrate, int mode, int constant, int whole, int channels) {
  if (opus_encoder_get_size(channels) > ROOM || opus_decoder_get_size(channels) > ROOM) return -100;
  int e = opus_encoder_init(enc, 48000, channels, OPUS_APPLICATION_AUDIO);
  if (!e) e = opus_decoder_init(dec, 48000, channels);
  if (e) return e;
  opus_encoder_ctl(enc, OPUS_SET_BITRATE(bitrate));
  opus_encoder_ctl(enc, OPUS_SET_COMPLEXITY(10));
  opus_encoder_ctl(enc, OPUS_SET_VBR(!constant));
  if (mode) opus_encoder_ctl(enc, OPUS_SET_FORCE_MODE(mode == 1 ? MODE_SILK_ONLY : mode == 2 ? MODE_CELT_ONLY : MODE_HYBRID));
  /* Speech alone stops at 8,000 Hz. Allowed any higher, Opus adds the music path. */
  if (mode == 1) opus_encoder_ctl(enc, OPUS_SET_MAX_BANDWIDTH(OPUS_BANDWIDTH_WIDEBAND));
  /* Both only makes sense with the highest pitches in. */
  if (mode == 3) opus_encoder_ctl(enc, OPUS_SET_BANDWIDTH(OPUS_BANDWIDTH_FULLBAND));
  opus_int32 delay = 0;
  opus_encoder_ctl(enc, OPUS_GET_LOOKAHEAD(&delay));
  nofill = 0;
  nocut = whole;
  return delay;
}

/* Squeeze the n samples in `sound` into `packet`. Returns its size in bytes. */
API(encode) int encode(int n) {
  __builtin_memset(&trace, 0, sizeof trace);
  __builtin_memset(&speech, 0, sizeof speech);
  return opus_encode_float(enc, sound, n, packet, sizeof packet);
}

/* Turn `packet` back into samples, in `sound`. */
API(decode) int decode(int bytes, int leave_empty) {
  nofill = leave_empty;
  return opus_decode_float(dec, packet, bytes, sound, 5760, 0);
}

/* A packet never came: cover the gap with n samples, in `sound`. */
API(cover) int cover(int n) { return opus_decode_float(dec, NULL, 0, sound, n, 0); }

/* Opus's own sound-to-pitches transform, on slices of 960 samples. In: 1,080
   samples (120 shared with the next slice). Out: 960 pitches. */
static float work[1080];
API(work) float *work_(void) { return work; }
API(to_pitches) void to_pitches(void) {
  int e;
  const CELTMode *m = opus_custom_mode_create(48000, 960, &e);
  float in[1080];
  __builtin_memcpy(in, work, sizeof in);  /* it scribbles on its input */
  clt_mdct_forward(&m->mdct, in, work, m->window, m->overlap, 0, 1, 0);
}
/* And back. `work` holds 960 pitches going in. `sound` keeps the running
   output: its first 120 samples carry over from the slice before. */
API(to_sound) void to_sound(void) {
  int e;
  const CELTMode *m = opus_custom_mode_create(48000, 960, &e);
  clt_mdct_backward(&m->mdct, work, sound, m->window, m->overlap, 0, 1, 0);
}

/* The little that Opus needs from a C library. PLAIN stops the compiler from
   turning these loops back into calls to themselves. */
#define PLAIN __attribute__((no_builtin))
PLAIN void *memcpy(void *a, const void *b, size_t n) { char *d = a; const char *s = b; while (n--) *d++ = *s++; return a; }
PLAIN void *memmove(void *a, const void *b, size_t n) {
  char *d = a; const char *s = b;
  if (d < s) while (n--) *d++ = *s++; else while (n--) d[n] = s[n];
  return a;
}
PLAIN void *memset(void *a, int v, size_t n) { char *d = a; while (n--) *d++ = (char)v; return a; }
PLAIN int memcmp(const void *a, const void *b, size_t n) {
  const unsigned char *x = a, *y = b;
  for (; n--; x++, y++) if (*x != *y) return *x - *y;
  return 0;
}
PLAIN size_t strlen(const char *s) { size_t n = 0; while (s[n]) n++; return n; }
_Noreturn void abort(void) { __builtin_trap(); }
void *malloc(size_t n) { (void)n; abort(); }  /* never used: everything above is fixed in size */
void *calloc(size_t a, size_t b) { (void)a; (void)b; abort(); }
void *realloc(void *p, size_t n) { (void)p; (void)n; abort(); }
void free(void *p) { (void)p; }
