package com.knowura.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

public class StudyWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        RemoteViews views = createViews(context);
        manager.updateAppWidget(ids, views);
    }

    protected RemoteViews createViews(Context context) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.study_widget);
        bind(context, views, R.id.widget_review, "review");
        bind(context, views, R.id.widget_explain, "explain");
        bind(context, views, R.id.widget_canvas, "canvas");
        return views;
    }

    protected static void bind(Context context, RemoteViews views, int id, String tool) {
        Uri url = Uri.parse("https://knowura.vercel.app/").buildUpon()
                .appendQueryParameter("learn", tool).build();
        Intent intent = new Intent(context, KnowuraLauncherActivity.class)
                .setAction(Intent.ACTION_VIEW).setData(url);
        views.setOnClickPendingIntent(id, PendingIntent.getActivity(context, id, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }
}
