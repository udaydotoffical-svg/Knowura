package com.knowura.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import java.text.DateFormat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class BriefingWidget extends StudyWidget {
    private static final String DONE = "com.knowura.app.SESSION_DONE";

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("daily_briefing", Context.MODE_PRIVATE);
    }

    static void refresh(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, BriefingWidget.class));
        if (ids.length > 0) new BriefingWidget().onUpdate(context, manager, ids);
    }

    private static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    private static int count(SharedPreferences saved) {
        return today().equals(saved.getString("day", "")) ? saved.getInt("count", 0) : 0;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!DONE.equals(intent.getAction())) {
            super.onReceive(context, intent);
            return;
        }
        SharedPreferences saved = prefs(context);
        saved.edit().putString("day", today()).putInt("count", count(saved) + 1).apply();
        refresh(context);
    }

    @Override
    protected RemoteViews createViews(Context context) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.briefing_widget);
        SharedPreferences saved = prefs(context);
        String exam = saved.getString("exam", "");
        String title = exam.isEmpty() ? "Knowura · Daily briefing" :
                exam + " · " + DateFormat.getDateInstance().format(new Date(saved.getLong("date", 0)));
        views.setTextViewText(R.id.brief_details, title + "\n" +
                saved.getString("revision", "Tap Edit to plan revision") + "\nToday · " +
                count(saved) + " / " + saved.getInt("goal", 3) + " sessions");
        views.setOnClickPendingIntent(R.id.brief_setup, PendingIntent.getActivity(context, 0,
                new Intent(context, BriefingActivity.class), PendingIntent.FLAG_IMMUTABLE));
        views.setOnClickPendingIntent(R.id.brief_done, PendingIntent.getBroadcast(context, 0,
                new Intent(context, BriefingWidget.class).setAction(DONE), PendingIntent.FLAG_IMMUTABLE));
        bind(context, views, R.id.brief_review, "review");
        return views;
    }
}
