package com.memorize.anki;

import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import okhttp3.MediaType;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

final class SyncTransport {
    private static final HttpUrl FOLDER = HttpUrl.get("https://dav.jianguoyun.com/dav/ContextSense%20Anki/");
    private static final HttpUrl SHARED = FOLDER.newBuilder().addPathSegment("同步共享").addPathSegment("").build();
    private static final HttpUrl BACKUPS = FOLDER.newBuilder().addPathSegment("apk备份").addPathSegment("").build();
    private static final String FILE = "contextsense-anki-sync.json";
    private static final String BACKUP_NAME = "[0-9]{2}-[0-9]{2}-[0-9]{4}-apk备份(?:-[0-9]{1,4})?\\.json";
    private static final int MAX_DRIVE_BYTES = 8 * 1024 * 1024;
    private static final String STRONG_TAG = "(?:\"[\\x21\\x23-\\x7e]*\"|[A-Za-z0-9._-]+)";
    private static final MediaType JSON = MediaType.get("application/json; charset=utf-8");
    private static final MediaType XML = MediaType.get("application/xml; charset=utf-8");
    private static final String LIST_REQUEST =
        "<?xml version=\"1.0\" encoding=\"utf-8\"?><propfind xmlns=\"DAV:\"><prop><resourcetype/></prop></propfind>";
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .callTimeout(45, TimeUnit.SECONDS)
        .build();

    static final class Reply {
        final int status;
        final String body;
        final String etag;

        Reply(int status, String body, String etag) {
            this.status = status;
            this.body = body;
            this.etag = etag;
        }
    }

    private static HttpUrl driveLocation(String target, String method, String name) {
        if (name == null) return null;
        if ("backup".equals(target)) {
            if (name.isEmpty() && ("MKCOL".equals(method) || "PROPFIND".equals(method))) return BACKUPS;
            if (name.matches(BACKUP_NAME) && ("GET".equals(method) || "PUT".equals(method) || "DELETE".equals(method))) {
                return BACKUPS.newBuilder().addPathSegment(name).build();
            }
            return null;
        }
        if (!name.isEmpty()) return null;
        if ("root".equals(target) && "MKCOL".equals(method)) return FOLDER;
        if ("legacy".equals(target) && "GET".equals(method)) return FOLDER.newBuilder().addPathSegment(FILE).build();
        if ("shared".equals(target)) {
            if ("MKCOL".equals(method)) return SHARED;
            if ("GET".equals(method) || "PUT".equals(method)) return SHARED.newBuilder().addPathSegment(FILE).build();
        }
        return null;
    }

    static Reply requestDrive(String user, String password, String method, String validator, String body,
            String target, String name) {
        boolean upload = "PUT".equals(method);
        boolean list = "PROPFIND".equals(method);
        HttpUrl location = driveLocation(target, method, name);
        if (location == null
            || user == null || user.length() > 512 || !user.matches("[^@\\s:]+@[^@\\s:]+")
            || password == null || password.isEmpty() || password.length() > 1024
            || validator == null || body == null || (upload
                ? !("*".equals(validator) || validator.matches(STRONG_TAG))
                : !(validator.isEmpty() && body.isEmpty()))) {
            return new Reply(400, "", "");
        }
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_DRIVE_BYTES) return new Reply(413, "", "");

        String authorization = "Basic " + Base64.encodeToString(
            (user + ":" + password).getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
        Request.Builder request = new Request.Builder()
            .url(location)
            .header("Authorization", authorization)
            .header("Accept", list ? "application/xml, text/xml" : "application/json")
            .header("Cache-Control", "no-cache")
            .method(method, upload ? RequestBody.create(bytes, JSON) : list ? RequestBody.create(LIST_REQUEST, XML) : null);
        if (upload) request.header("*".equals(validator) ? "If-None-Match" : "If-Match", validator);
        if (list) request.header("Depth", "1");

        try (Response response = CLIENT.newCall(request.build()).execute()) {
            int status = response.code();
            String etag = response.header("ETag", "");
            boolean readBody = ("GET".equals(method) && status == 200) || (list && status == 207);
            return new Reply(status, readBody ? readFile(response) : "", etag);
        } catch (FileTooLarge ignored) {
            return new Reply(413, "", "");
        } catch (Exception ignored) {
            return new Reply(0, "", "");
        }
    }

    private static String readFile(Response response) throws Exception {
        try (InputStream stream = response.body().byteStream();
                ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = stream.read(buffer)) != -1) {
                if (output.size() + read > MAX_DRIVE_BYTES) throw new FileTooLarge();
                output.write(buffer, 0, read);
            }
            return new String(output.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static final class FileTooLarge extends Exception {}
}
