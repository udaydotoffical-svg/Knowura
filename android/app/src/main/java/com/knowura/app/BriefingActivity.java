package com.knowura.app;

import android.app.Activity;
import android.content.ComponentName;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.InputType;
import android.widget.Button;
import android.widget.DatePicker;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.Calendar;

public class BriefingActivity extends Activity {
    private LinearLayout form;

    private EditText field(String label, String value) {
        EditText input = new EditText(this);
        input.setHint(label);
        input.setContentDescription(label);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(48)});
        input.setText(value);
        form.addView(input);
        return input;
    }

    private void heading(String title) {
        TextView label = new TextView(this);
        label.setText(title);
        label.setTextSize(20);
        label.setTextColor(0xFF22E5FF);
        form.addView(label);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView scroll = new ScrollView(this);
        form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        int gap = (int) (20 * getResources().getDisplayMetrics().density);
        form.setPadding(gap, gap * 2, gap, gap * 2);
        scroll.addView(form);
        setContentView(scroll);
        SharedPreferences saved = BriefingWidget.prefs(this);
        heading("Daily briefing · this phone");
        EditText exam = field("Exam name", saved.getString("exam", ""));
        Calendar date = Calendar.getInstance();
        date.setTimeInMillis(saved.getLong("date", System.currentTimeMillis()));
        DatePicker picker = new DatePicker(this);
        picker.updateDate(date.get(Calendar.YEAR), date.get(Calendar.MONTH), date.get(Calendar.DAY_OF_MONTH));
        form.addView(picker);
        EditText revision = field("Revision reminder", saved.getString("revision", ""));
        heading("Daily session goal");
        EditText goal = field("Sessions", Integer.toString(saved.getInt("goal", 3)));
        goal.setInputType(InputType.TYPE_CLASS_NUMBER);
        Button save = new Button(this);
        save.setText("Save briefing");
        save.setOnClickListener(v -> {
            String target = goal.getText().toString();
            if (!target.matches("[1-9][0-9]?")) {
                goal.setError("Choose 1 to 99");
                return;
            }
            date.set(picker.getYear(), picker.getMonth(), picker.getDayOfMonth());
            saved.edit().putString("exam", exam.getText().toString().trim())
                    .putLong("date", date.getTimeInMillis())
                    .putString("revision", revision.getText().toString().trim())
                    .putInt("goal", Integer.parseInt(target)).apply();
            BriefingWidget.refresh(this);
            finish();
        });
        form.addView(save);
        heading("Home screen icon");
        String[] icons = {"Classic", "Pixel", "Orbit"};
        for (String name : icons) {
            Button button = new Button(this);
            button.setText(name);
            button.setOnClickListener(v -> {
                setIcon(name, PackageManager.COMPONENT_ENABLED_STATE_ENABLED);
                for (String other : icons) {
                    if (!other.equals(name)) setIcon(other, PackageManager.COMPONENT_ENABLED_STATE_DISABLED);
                }
            });
            form.addView(button);
        }
    }

    private void setIcon(String name, int state) {
        ComponentName component = new ComponentName(this, getPackageName() + "." + name + "Icon");
        getPackageManager().setComponentEnabledSetting(component, state, PackageManager.DONT_KILL_APP);
    }
}
