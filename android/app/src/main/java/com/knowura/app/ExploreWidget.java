package com.knowura.app;

import android.content.Context;
import android.widget.RemoteViews;

public final class ExploreWidget extends StudyWidget {
    @Override
    protected RemoteViews createViews(Context context) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.explore_widget);
        bind(context, views, R.id.widget_debate, "debate");
        bind(context, views, R.id.widget_galaxy, "galaxy");
        bind(context, views, R.id.widget_wrapped, "wrapped");
        return views;
    }
}
