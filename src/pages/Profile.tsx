import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { User, Settings, BookOpen, Heart, LogOut, Edit2, Save, X, XCircle, AlertTriangle, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { Navigate, Link } from 'react-router-dom';
import { useUserRole } from '@/hooks/useUserRole';
import { NotificationPreferences } from '@/components/NotificationPreferences';

interface Profile {
  id: string;
  user_id: string;
  full_name: string | null;
  phone_number: string | null;
  preferred_class: string;
  layover_tolerance: number;
  notification_preferences: any;
  journey_preferences: any;
}

interface Booking {
  id: string;
  booking_reference: string;
  from_station: string;
  to_station: string;
  journey_date: string;
  departure_time: string;
  arrival_time: string;
  coach_class: string;
  passenger_count: number;
  total_amount: number;
  status: string;
  is_split_journey: boolean;
  layover_stations: string[] | null;
  train_no: string | null;
  train_name: string | null;
  coach_no: string | null;
  seat_no: string | null;
  seat_type: string | null;
}

const Profile = () => {
  const { user, signOut, loading: authLoading } = useAuth();
  const { role } = useUserRole();
  const { toast } = useToast();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editData, setEditData] = useState({
    full_name: '',
    phone_number: '',
    preferred_class: 'sleeper',
    layover_tolerance: 60,
  });

  // Redirect if not authenticated
  if (!authLoading && !user) {
    return <Navigate to="/auth" replace />;
  }

  useEffect(() => {
    if (user) {
      fetchProfile();
      fetchBookings();
    }
  }, [user]);

  const fetchProfile = async () => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('user_id', user?.id)
        .single();

      if (error && error.code !== 'PGRST116') {
        throw error;
      }

      if (data) {
        setProfile(data);
        setEditData({
          full_name: data.full_name || '',
          phone_number: data.phone_number || '',
          preferred_class: data.preferred_class || 'sleeper',
          layover_tolerance: data.layover_tolerance || 60,
        });
      } else {
        // Create profile if it doesn't exist
        const { data: newProfile, error: createError } = await supabase
          .from('profiles')
          .insert([{
            user_id: user?.id,
            full_name: user?.user_metadata?.full_name || '',
          }])
          .select()
          .single();

        if (createError) throw createError;
        setProfile(newProfile);
      }
    } catch (error) {
      console.error('Error fetching profile:', error);
      toast({
        title: 'Error',
        description: 'Failed to load profile data',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchBookings = async () => {
    try {
      const { data, error } = await supabase
        .from('bookings')
        .select('*')
        .eq('user_id', user?.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setBookings(data || []);
    } catch (error) {
      console.error('Error fetching bookings:', error);
    }
  };

  // Seat type mapping function
  const mapSeatType = (code: string | null): string => {
    if (!code) return 'Not Assigned';
    
    const seatTypeMap: { [key: string]: string } = {
      'LB': 'Lower Berth',
      'MB': 'Middle Berth', 
      'UB': 'Upper Berth',
      'SL': 'Side Lower',
      'SU': 'Side Upper',
      'Window': 'Window Seat',
      'Middle': 'Middle Seat',
      'Aisle': 'Aisle Seat'
    };
    
    return seatTypeMap[code] || code;
  };

  // Cancel booking function
  const handleCancelBooking = async (bookingId: string) => {
    try {
      const { data, error } = await supabase.functions.invoke('bookings', {
        body: { 
          action: 'cancel',
          bookingId 
        }
      });

      if (error) {
        console.error('Error cancelling booking:', error);
        throw error;
      }

      toast({
        title: 'Booking Cancelled',
        description: 'Your booking has been cancelled successfully.',
      });

      // Refresh bookings list
      fetchBookings();
    } catch (error) {
      console.error('Error cancelling booking:', error);
      toast({
        title: 'Cancellation Failed',
        description: 'Failed to cancel booking. Please try again.',
        variant: 'destructive',
      });
    }
  };

  const handleUpdateProfile = async () => {
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: editData.full_name,
          phone_number: editData.phone_number,
          preferred_class: editData.preferred_class,
          layover_tolerance: editData.layover_tolerance,
        })
        .eq('user_id', user?.id);

      if (error) throw error;

      await fetchProfile();
      setEditing(false);
      toast({
        title: 'Profile Updated',
        description: 'Your profile has been updated successfully.',
      });
    } catch (error) {
      console.error('Error updating profile:', error);
      toast({
        title: 'Update Failed',
        description: 'Failed to update profile. Please try again.',
        variant: 'destructive',
      });
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'confirmed':
        return 'bg-green-500/20 text-green-300';
      case 'cancelled':
        return 'bg-red-500/20 text-red-300';
      case 'completed':
        return 'bg-blue-500/20 text-blue-300';
      case 'waitlisted':
        return 'bg-yellow-500/20 text-yellow-300';
      case 'split':
        return 'bg-purple-500/20 text-purple-300';
      case 'layover':
        return 'bg-orange-500/20 text-orange-300';
      default:
        return 'bg-gray-500/20 text-gray-300';
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full mx-auto"></div>
          <p className="text-muted-foreground">Loading your profile...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pt-20 pb-8">
      <div className="responsive-container space-y-6 lg:space-y-8">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="text-center space-y-3 lg:space-y-4"
        >
          <h1 className="text-3xl lg:text-4xl font-bold gradient-text">My Profile</h1>
          <p className="text-muted-foreground text-sm lg:text-base">Manage your account and journey preferences</p>
        </motion.div>

        <div className="grid lg:grid-cols-4 gap-6 lg:gap-8">
          {/* Profile Sidebar */}
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="lg:col-span-1"
          >
            <Card className="glass-card card-hover">
              <CardContent className="p-4 lg:p-6 text-center space-y-4 lg:space-y-6">
                <div className="relative">
                  <div className="w-16 h-16 lg:w-20 lg:h-20 bg-gradient-primary rounded-full flex items-center justify-center mx-auto hover-scale">
                    <User className="w-8 h-8 lg:w-10 lg:h-10 text-white" />
                  </div>
                  <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-green-500 rounded-full border-2 border-card"></div>
                </div>
                <div className="space-y-1">
                  <h3 className="text-lg lg:text-xl font-semibold text-foreground line-clamp-1">
                    {profile?.full_name || 'User'}
                  </h3>
                  <p className="text-muted-foreground text-sm truncate">{user?.email}</p>
                </div>
                {role && role !== 'user' && (
                  <Link to={
                    role === 'super_admin' ? '/admin/super' :
                    role === 'zone_admin' ? '/admin/zone' :
                    role === 'division_admin' ? '/admin/division' :
                    role === 'station_admin' ? '/admin/station' :
                    role === 'tte' ? '/admin/tte' : '/'
                  }>
                    <Button variant="default" className="w-full btn-animate touch-target mb-2">
                      <ShieldCheck className="w-4 h-4 mr-2" />
                      Admin Dashboard
                    </Button>
                  </Link>
                )}
                <Button onClick={signOut} variant="outline" className="w-full btn-animate touch-target">
                  <LogOut className="w-4 h-4 mr-2" />
                  Sign Out
                </Button>
              </CardContent>
            </Card>
          </motion.div>

          {/* Main Content */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.6, delay: 0.4 }}
            className="lg:col-span-3"
          >
            <Tabs defaultValue="bookings" className="w-full">
              <TabsList className="grid w-full grid-cols-3 h-auto p-1">
                <TabsTrigger value="bookings" className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2 py-2 px-2 sm:px-4 text-xs sm:text-sm">
                  <BookOpen className="w-4 h-4" />
                  <span className="hidden sm:inline">My Bookings</span>
                  <span className="sm:hidden">Bookings</span>
                </TabsTrigger>
                <TabsTrigger value="settings" className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2 py-2 px-2 sm:px-4 text-xs sm:text-sm">
                  <Settings className="w-4 h-4" />
                  <span className="hidden sm:inline">Settings</span>
                  <span className="sm:hidden">Settings</span>
                </TabsTrigger>
                <TabsTrigger value="preferences" className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2 py-2 px-2 sm:px-4 text-xs sm:text-sm">
                  <Heart className="w-4 h-4" />
                  <span className="hidden sm:inline">Preferences</span>
                  <span className="sm:hidden">Prefs</span>
                </TabsTrigger>
              </TabsList>

              {/* Bookings Tab */}
              <TabsContent value="bookings" className="space-y-4 lg:space-y-6 mt-4 lg:mt-6">
                <Card className="glass-card card-hover">
                  <CardHeader className="pb-3 lg:pb-6">
                    <CardTitle className="text-lg lg:text-xl">Recent Bookings</CardTitle>
                  </CardHeader>
                  <CardContent className="px-4 lg:px-6 pb-4 lg:pb-6">
                    {bookings.length === 0 ? (
                      <div className="text-center py-6 lg:py-8 space-y-3 lg:space-y-4">
                        <BookOpen className="w-10 h-10 lg:w-12 lg:h-12 text-muted-foreground mx-auto" />
                        <div>
                          <h3 className="text-base lg:text-lg font-semibold text-foreground">No bookings yet</h3>
                          <p className="text-sm lg:text-base text-muted-foreground">Start planning your first journey!</p>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3 lg:space-y-4 max-h-96 overflow-y-auto">
                        {bookings.map((booking) => (
                          <motion.div
                            key={booking.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className={`border border-border rounded-lg p-3 lg:p-4 space-y-4 card-hover ${
                              booking.status === 'cancelled' ? 'opacity-60 bg-muted/20' : ''
                            }`}
                          >
                            {/* Header with train info and status */}
                            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2">
                              <div className="min-w-0 flex-1 space-y-1">
                                <h4 className="font-semibold text-foreground text-sm lg:text-base flex items-center gap-2">
                                  <span className="truncate">
                                    {booking.train_name || 'Express Train'} ({booking.train_no || '12345'})
                                  </span>
                                </h4>
                                <p className="font-medium text-primary text-xs lg:text-sm truncate">
                                  {booking.from_station} → {booking.to_station}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  Ref: {booking.booking_reference}
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge className={`${getStatusColor(booking.status)} text-xs shrink-0 capitalize`}>
                                  {booking.status}
                                </Badge>
                                {booking.status === 'confirmed' && (
                                  <Button
                                    onClick={() => handleCancelBooking(booking.id)}
                                    variant="outline"
                                    size="sm"
                                    className="text-red-500 hover:text-red-600 hover:bg-red-50 border-red-200 h-7 px-2 text-xs"
                                  >
                                    <XCircle className="w-3 h-3 mr-1" />
                                    Cancel
                                  </Button>
                                )}
                              </div>
                            </div>

                            {/* Journey Details Grid */}
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4 text-xs lg:text-sm">
                              <div className="min-w-0">
                                <span className="text-muted-foreground block">Date:</span>
                                <p className="font-medium truncate">
                                  {new Date(booking.journey_date).toLocaleDateString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric'
                                  })}
                                </p>
                              </div>
                              <div className="min-w-0">
                                <span className="text-muted-foreground block">Time:</span>
                                <p className="font-medium truncate">
                                  {booking.departure_time} - {booking.arrival_time}
                                </p>
                              </div>
                              <div className="min-w-0">
                                <span className="text-muted-foreground block">Coach:</span>
                                <p className="font-medium truncate">{booking.coach_no || 'S1'}</p>
                              </div>
                              <div className="min-w-0">
                                <span className="text-muted-foreground block">Amount:</span>
                                <p className="font-medium truncate">₹{booking.total_amount}</p>
                              </div>
                            </div>

                            {/* Seat Details */}
                            <div className="grid grid-cols-2 gap-3 lg:gap-4 text-xs lg:text-sm p-2 bg-muted/10 rounded">
                              <div className="min-w-0">
                                <span className="text-muted-foreground block">Seat Number:</span>
                                <p className="font-medium truncate">{booking.seat_no || '1'}</p>
                              </div>
                              <div className="min-w-0">
                                <span className="text-muted-foreground block">Seat Type:</span>
                                <p className="font-medium truncate">{mapSeatType(booking.seat_type)}</p>
                              </div>
                            </div>

                            {/* Class and Route Type */}
                            <div className="flex flex-wrap gap-2 items-center justify-between text-xs">
                              <div className="flex gap-2 items-center">
                                <Badge variant="secondary" className="text-xs">
                                  {booking.coach_class.toUpperCase()}
                                </Badge>
                                {booking.is_split_journey && (
                                  <Badge variant="outline" className="text-xs border-orange-300 text-orange-600">
                                    Split Route
                                  </Badge>
                                )}
                              </div>
                              {booking.is_split_journey && booking.layover_stations && (
                                <div className="text-xs">
                                  <span className="text-muted-foreground">Via:</span>
                                  <span className="font-medium text-primary ml-1 truncate">
                                    {booking.layover_stations.join(', ')}
                                  </span>
                                </div>
                              )}
                            </div>
                          </motion.div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* Settings Tab - Notifications */}
              <TabsContent value="settings" className="space-y-6">
                <NotificationPreferences />
              </TabsContent>

              {/* Preferences Tab */}
              <TabsContent value="preferences" className="space-y-6">
                <Card className="glass-card">
                  <CardHeader className="flex flex-row items-center justify-between">
                    <CardTitle>Journey Preferences</CardTitle>
                    {!editing ? (
                      <Button onClick={() => setEditing(true)} variant="outline" size="sm">
                        <Edit2 className="w-4 h-4 mr-2" />
                        Edit
                      </Button>
                    ) : (
                      <div className="flex space-x-2">
                        <Button onClick={handleUpdateProfile} size="sm">
                          <Save className="w-4 h-4 mr-2" />
                          Save
                        </Button>
                        <Button onClick={() => setEditing(false)} variant="outline" size="sm">
                          <X className="w-4 h-4 mr-2" />
                          Cancel
                        </Button>
                      </div>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {!editing && (
                      <div className="bg-muted/20 border border-border rounded-lg p-3 text-sm text-muted-foreground">
                        <p>Click the "Edit" button above to modify your journey preferences.</p>
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="preferred_class">Preferred Class</Label>
                        <select
                          id="preferred_class"
                          className="w-full p-2 bg-background border border-input rounded-md focus:ring-2 focus:ring-primary focus:border-primary"
                          value={editing ? editData.preferred_class : profile?.preferred_class || 'sleeper'}
                          onChange={(e) => setEditData({ ...editData, preferred_class: e.target.value })}
                          disabled={!editing}
                        >
                          <option value="sleeper">Sleeper</option>
                          <option value="3ac">3 Tier AC</option>
                          <option value="2ac">2 Tier AC</option>
                          <option value="1ac">First AC</option>
                          <option value="cc">Chair Car</option>
                          <option value="ec">AC Chair Car</option>
                        </select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="layover_tolerance">Layover Tolerance</Label>
                        <select
                          id="layover_tolerance"
                          className="w-full p-2 bg-background border border-input rounded-md focus:ring-2 focus:ring-primary focus:border-primary"
                          value={editing ? editData.layover_tolerance : profile?.layover_tolerance || 60}
                          onChange={(e) => setEditData({ ...editData, layover_tolerance: parseInt(e.target.value) })}
                          disabled={!editing}
                        >
                          <option value="30">30 minutes</option>
                          <option value="60">1 hour</option>
                          <option value="90">1.5 hours</option>
                          <option value="120">2 hours</option>
                          <option value="150">2.5 hours</option>
                          <option value="180">3 hours</option>
                          <option value="210">3.5 hours</option>
                          <option value="240">4 hours</option>
                          <option value="270">4.5 hours</option>
                          <option value="300">5 hours</option>
                          <option value="330">5.5 hours</option>
                          <option value="360">6 hours</option>
                        </select>
                      </div>
                    </div>
                    <div className="text-sm text-muted-foreground">
                      <p>These preferences will be used as defaults when searching for journeys.</p>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </motion.div>
        </div>
      </div>
    </div>
  );
};

export default Profile;