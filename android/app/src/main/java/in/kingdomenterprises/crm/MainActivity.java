package in.kingdomenterprises.crm;

import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.net.Uri;
import android.widget.*;
import android.view.View;
import android.text.InputType;
import android.graphics.Color;

public class MainActivity extends Activity {
    private static final String BASE="https://kingdom-enterprises-crm-independent.kingdomenterprisesofficial.workers.dev";
    private EditText invitation;
    private LinearLayout content;
    private int dp(int size){return Math.round(size*getResources().getDisplayMetrics().density);}
    private void button(String label,View.OnClickListener action){
        Button b=new Button(this); b.setText(label);b.setAllCaps(false);b.setOnClickListener(action);content.addView(b);
    }
    private void open(String url){
        Intent visit=new Intent(Intent.ACTION_VIEW,Uri.parse(url));
        Bundle options=new Bundle();
        options.putBinder("android.support.customtabs.extra.SESSION",null);
        visit.putExtras(options);
        try{startActivity(visit);}catch(android.content.ActivityNotFoundException e){Toast.makeText(this,"Install a browser to open your workspace.",Toast.LENGTH_LONG).show();}
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        ScrollView page=new ScrollView(this);
        page.setBackgroundColor(Color.rgb(255,253,247));
        page.setOnApplyWindowInsetsListener((v,i)->{v.setPadding(0,i.getSystemWindowInsetTop(),0,i.getSystemWindowInsetBottom());return i;});
        content=new LinearLayout(this);content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(24),dp(24),dp(24),dp(24));page.addView(content);setContentView(page);
        ImageView logo=new ImageView(this);logo.setImageResource(R.drawable.kingdom);logo.setContentDescription("Kingdom Enterprises");
        content.addView(logo,new LinearLayout.LayoutParams(dp(96),dp(96)));
        TextView title=new TextView(this);title.setText("Kingdom Enterprises CRM");title.setTextSize(24);content.addView(title);
        button("Employee login",v->open(BASE+"/sales"));
        button("Owner / administrator email login",v->open(BASE+"/owner/login"));
        TextView guide=new TextView(this);guide.setText("Salespeople and telecallers: open the staff workspace and enter your username and password. Owners and administrators use email verification. New administrators must activate their personal invitation below.");content.addView(guide);
        invitation=new EditText(this);invitation.setHint("Administrator invitation link");invitation.setSingleLine();invitation.setSaveEnabled(false);invitation.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);content.addView(invitation);
        if(Intent.ACTION_SEND.equals(getIntent().getAction()))invitation.setText(getIntent().getStringExtra(Intent.EXTRA_TEXT));
        button("Activate invitation",v->{String value=invitation.getText().toString().trim();
            Uri link=Uri.parse(value);
            String fragment=link.getFragment();
            if("https".equals(link.getScheme()) && Uri.parse(BASE).getHost().equalsIgnoreCase(link.getHost()) && link.getUserInfo()==null && link.getPort()==-1 && link.getQuery()==null && ("/owner/login".equals(link.getPath())||"/sales".equals(link.getPath())) && fragment!=null && fragment.matches("access=(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}){2}")){
                invitation.setText("");open(BASE+"/owner/login#"+fragment);
            }else invitation.setError("Paste a new invitation link from the independent CRM.");
        });
        button("Share mobile link",v->{Intent send=new Intent(Intent.ACTION_SEND);send.setType("text/plain");send.putExtra(Intent.EXTRA_TEXT,BASE+"/sales");startActivity(Intent.createChooser(send,"Share Kingdom CRM"));});
    }
}
