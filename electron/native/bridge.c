#include <node_api.h>
#include <stdlib.h>
#include <string.h>

extern void trace_capture_start(int typing, int app_text, void (*callback)(const char *), const char *conversation_sources);
extern void trace_capture_stop(void);
static napi_threadsafe_function messages = NULL;

static void deliver(napi_env env, napi_value callback, void *context, void *data) {
  (void)context;
  if (env && callback && data) {
    napi_value line, receiver;
    napi_create_string_utf8(env, (const char *)data, NAPI_AUTO_LENGTH, &line);
    napi_get_undefined(env, &receiver);
    napi_call_function(env, receiver, callback, 1, &line, NULL);
  }
  free(data);
}

static void receive(const char *line) {
  if (!messages || !line) return;
  char *copy = strdup(line);
  if (!copy) return;
  if (napi_call_threadsafe_function(messages, copy, napi_tsfn_nonblocking) != napi_ok) free(copy);
}

static void shutdown_capture(void) {
  trace_capture_stop();
  if (messages) {
    napi_threadsafe_function old = messages;
    messages = NULL;
    napi_release_threadsafe_function(old, napi_tsfn_abort);
  }
}

static void cleanup(void *unused) { (void)unused; shutdown_capture(); }

static napi_value start(napi_env env, napi_callback_info info) {
  size_t count = 4;
  napi_value args[4], result, resource;
  bool typing = false, app_text = false;
  napi_get_cb_info(env, info, &count, args, NULL, NULL);
  napi_valuetype callback_type;
  if (count < 3 || napi_typeof(env, args[2], &callback_type) != napi_ok || callback_type != napi_function ||
      napi_get_value_bool(env, args[0], &typing) != napi_ok || napi_get_value_bool(env, args[1], &app_text) != napi_ok) {
    napi_throw_type_error(env, NULL, "start requires typing, appText, and a message callback");
    return NULL;
  }
  char sources[4096] = {0};
  if (count == 4) {
    size_t length;
    if (napi_get_value_string_utf8(env, args[3], NULL, 0, &length) != napi_ok ||
        length >= sizeof(sources) ||
        napi_get_value_string_utf8(env, args[3], sources, sizeof(sources), NULL) != napi_ok) {
      napi_throw_type_error(env, NULL, "conversation sources must be a JSON string under 4096 bytes");
      return NULL;
    }
  }
  shutdown_capture();
  napi_create_string_utf8(env, "Trace native capture", NAPI_AUTO_LENGTH, &resource);
  if (napi_create_threadsafe_function(env, args[2], NULL, resource, 512, 1, NULL, NULL, NULL, deliver, &messages) != napi_ok) {
    napi_throw_error(env, NULL, "Could not create capture callback");
    return NULL;
  }
  napi_unref_threadsafe_function(env, messages);
  trace_capture_start(typing ? 1 : 0, app_text ? 1 : 0, receive, sources);
  napi_get_undefined(env, &result);
  return result;
}

static napi_value stop(napi_env env, napi_callback_info info) {
  (void)info;
  shutdown_capture();
  napi_value result;
  napi_get_undefined(env, &result);
  return result;
}

static napi_value initialize(napi_env env, napi_value exports) {
  napi_property_descriptor descriptors[] = {
    {"start", NULL, start, NULL, NULL, NULL, napi_default, NULL},
    {"stop", NULL, stop, NULL, NULL, NULL, napi_default, NULL}
  };
  napi_define_properties(env, exports, 2, descriptors);
  napi_add_env_cleanup_hook(env, cleanup, NULL);
  return exports;
}

NAPI_MODULE(trace_capture, initialize)
