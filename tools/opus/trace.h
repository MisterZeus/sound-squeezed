/* Notes what the real codec did with one slice of sound, so the page can show
   it. Reading these never changes what Opus writes. `nofill` and `nocut` are the exceptions. The first:
   it makes the decoder leave empty bands empty, for the section on filling. */
#ifndef TRACE_H
#define TRACE_H
enum { STAGES = 12, BANDS = 21, MOST = 960 };
typedef struct {
  /* from the encoder */
  int n;                  /* pitches in the slice */
  int short_blocks;       /* 0, or how many short pieces it was cut into */
  float loud[BANDS];      /* loudness of each band, before rounding (log2) */
  float shape[MOST];      /* the pitches, each band scaled to a length of 1 */
  /* from the decoder */
  int total[STAGES];      /* bits read by the end of each stage, in eighths */
  int raw[STAGES];        /* of those, whole bits read from the packet's end */
  float loud_coarse[BANDS], loud_fine[BANDS], loud_final[BANDS];
  int bits[BANDS];        /* spent on each band's shape, in eighths */
  int pulses[BANDS];
  int filled[BANDS];      /* pitches with no pulses of their own */
  int fine[BANDS];        /* bits spent on each band's fine loudness */
  int boost[BANDS];       /* extra bits the encoder asked for, in eighths */
  int resolution[BANDS];  /* time against pitch trade (tf_change) */
  int coded, trim, spread, pitch, silence, bands;
  float made[MOST];       /* the shape as decoded, holes filled */
} Trace;
extern Trace trace;
extern int nofill;
extern int nocut;  /* and this makes the encoder never cut a slice into short pieces, for the section on hits */
#endif
