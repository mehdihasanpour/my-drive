package com.ganje.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

// Lets the camera write a photo into the app's private cache, not the gallery.
public class PhotoProvider extends ContentProvider {
    static Uri newPhoto() {
        return Uri.parse("content://com.ganje.app.photos/photo-" + System.currentTimeMillis() + ".jpg");
    }

    static void clear(Context context) {
        File[] files = folder(context).listFiles();
        if (files != null) for (File file : files) file.delete();
    }

    private static File folder(Context context) {
        File dir = new File(context.getCacheDir(), "photos");
        dir.mkdirs();
        return dir;
    }

    private File file(Uri uri) {
        return new File(folder(getContext()), new File(uri.getLastPathSegment()).getName());
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.parseMode(mode));
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String order) {
        String[] columns = projection != null ? projection : new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        Object[] row = new Object[columns.length];
        for (int i = 0; i < columns.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(columns[i])) row[i] = file(uri).getName();
            else if (OpenableColumns.SIZE.equals(columns[i])) row[i] = file(uri).length();
        }
        MatrixCursor cursor = new MatrixCursor(columns);
        cursor.addRow(row);
        return cursor;
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "image/jpeg"; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String selection, String[] args) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { return 0; }
}
