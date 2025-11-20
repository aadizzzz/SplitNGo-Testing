import { useState, useCallback } from 'react';

export interface Station {
  station_code: string;
  station_name: string;
  arrival: string;
  departure: string;
  distance: number;
}

export type RouteCategory = 
  | 'best-seat-chance'
  | 'high-confidence-split'
  | 'same-train-segment'
  | 'cross-train-layover'
  | 'direct-route'
  | 'low-probability';

export interface RouteResult {
  trainId: string;
  trainName: string;
  sourceStation: Station;
  destinationStation: Station;
  duration: string;
  distance: number;
  type: 'direct' | 'layover';
  seatConfidence: number; // 0-100 score
  category: RouteCategory;
  reason: string; // Why this route is recommended
  segments?: Array<{
    trainId: string;
    trainName: string;
    from: string;
    to: string;
    departure: string;
    arrival: string;
    distance: number;
    seatAvailability?: 'high' | 'medium' | 'low';
  }>;
  layoverStation?: string;
  layoverDuration?: string;
}

export interface TrainRoute {
  train_name: string;
  route: Station[];
}

export interface TrainRoutes {
  [key: string]: TrainRoute;
}

export const useTrainRoutes = () => {
  const [trainRoutes, setTrainRoutes] = useState<TrainRoutes>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTrainRoutes = useCallback(async () => {
    if (Object.keys(trainRoutes).length > 0) {
      return trainRoutes; // Return cached data if already loaded
    }

    setLoading(true);
    setError(null);
    
    try {
      const response = await fetch('/train_routes.json');
      if (!response.ok) {
        throw new Error('Failed to fetch train routes');
      }
      const data = await response.json();
      setTrainRoutes(data);
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      throw err;
    } finally {
      setLoading(false);
    }
  }, [trainRoutes]);

  // Major junctions that typically have better seat availability
  const majorJunctions = ['NDLS', 'LKO', 'CNB', 'ALD', 'BPL', 'JP', 'AGC', 'JHS', 'NGP', 'BSP'];

  // Calculate seat confidence score based on route characteristics
  const calculateSeatConfidence = (
    route: Omit<RouteResult, 'seatConfidence' | 'category' | 'reason'>,
    hasDirectRoute: boolean
  ): { confidence: number; category: RouteCategory; reason: string } => {
    let confidence = 50; // Base confidence
    let category: RouteCategory = 'low-probability';
    let reason = '';

    if (route.type === 'direct') {
      // Direct routes typically have lower seat availability on long-distance trains
      const distanceKm = route.distance;
      if (distanceKm < 200) {
        confidence = 70;
        category = 'direct-route';
        reason = 'Short distance direct route - good seat availability expected';
      } else {
        confidence = 35;
        category = 'low-probability';
        reason = 'Long distance direct route - typically has waitlist, consider split options';
      }
    } else if (route.type === 'layover') {
      // Layover routes generally have better seat confirmation chances
      confidence = 75;
      category = 'high-confidence-split';
      reason = 'Split journey increases seat confirmation probability';

      // Boost confidence if layover is at a major junction
      if (route.layoverStation && majorJunctions.includes(route.layoverStation.split(' ')[0])) {
        confidence = 85;
        category = 'best-seat-chance';
        reason = `Split at major junction ${route.layoverStation} - highest seat availability probability`;
      }

      // Check if segments use same or different trains
      if (route.segments && route.segments.length === 2) {
        const [seg1, seg2] = route.segments;
        if (seg1.trainId === seg2.trainId) {
          confidence = 80;
          category = 'same-train-segment';
          reason = `Same train split journey via ${route.layoverStation} - better seat availability in segments`;
        } else {
          confidence = 78;
          category = 'cross-train-layover';
          reason = `Cross-train connection at ${route.layoverStation} - independent seat availability per segment`;
        }
      }

      // Penalize very long layovers
      if (route.layoverDuration) {
        const layoverMinutes = parseLayoverDuration(route.layoverDuration);
        if (layoverMinutes > 240) { // More than 4 hours
          confidence -= 10;
        }
      }
    }

    // If there's a direct route available, layover options are alternatives for better seats
    if (hasDirectRoute && route.type === 'layover') {
      if (confidence > 70) {
        reason += ' - Recommended over direct route for confirmed seats';
      }
    }

    return { confidence: Math.min(100, Math.max(0, confidence)), category, reason };
  };

  const parseLayoverDuration = (duration: string): number => {
    const hourMatch = duration.match(/(\d+)h/);
    const minMatch = duration.match(/(\d+)m/);
    return (hourMatch ? parseInt(hourMatch[1]) * 60 : 0) + (minMatch ? parseInt(minMatch[1]) : 0);
  };

  // Estimate price based on distance (approximate ₹0.5 per km)
  const estimatePrice = (distance: number): number => {
    return Math.round(distance * 0.5);
  };

  // Find routes between two stations with preference-based filtering
  const findRoutes = async (sourceStationName: string, destinationStationName: string, preference: string = 'allow-layover') => {
    const routesData = await fetchTrainRoutes();
    const foundRoutes: RouteResult[] = [];

    // First, find direct routes
    const directRoutes: RouteResult[] = [];
    Object.entries(routesData as TrainRoutes).forEach(([trainId, train]) => {
      const sourceIndex = train.route.findIndex(station => station.station_name === sourceStationName);
      const destIndex = train.route.findIndex(station => station.station_name === destinationStationName);

      if (sourceIndex !== -1 && destIndex !== -1 && sourceIndex < destIndex) {
        const sourceStation = train.route[sourceIndex];
        const destinationStation = train.route[destIndex];
        
        const depTime = sourceStation.departure;
        const arrTime = destinationStation.arrival;
        const distance = destinationStation.distance - sourceStation.distance;
        
        directRoutes.push({
          trainId,
          trainName: train.train_name,
          sourceStation,
          destinationStation,
          duration: calculateDuration(depTime, arrTime),
          distance,
          type: 'direct',
          seatConfidence: 0, // Will be calculated
          category: 'direct-route',
          reason: ''
        });
      }
    });

    // Apply preference-based filtering
    if (preference === 'full-journey') {
      // Only show direct routes
      foundRoutes.push(...directRoutes);
    } else if (preference === 'allow-split') {
      // Show direct routes + same-train split options
      foundRoutes.push(...directRoutes);
      const sameTrainSplits = findSameTrainSplits(routesData as TrainRoutes, sourceStationName, destinationStationName);
      foundRoutes.push(...sameTrainSplits);
    } else if (preference === 'allow-layover') {
      // Show direct routes + layover routes
      foundRoutes.push(...directRoutes);
      const layoverRoutes = findLayoverRoutes(routesData as TrainRoutes, sourceStationName, destinationStationName);
      foundRoutes.push(...layoverRoutes);
    }

    // FALLBACK: If no routes found at all, try cross-train layover as last resort
    // This helps connect non-directly connected stations via intermediate junctions
    if (foundRoutes.length === 0) {
      const layoverRoutes = findLayoverRoutes(routesData as TrainRoutes, sourceStationName, destinationStationName);
      foundRoutes.push(...layoverRoutes);
    }

    // Calculate seat confidence for all routes
    const hasDirectRoute = directRoutes.length > 0;
    foundRoutes.forEach(route => {
      const { confidence, category, reason } = calculateSeatConfidence(route, hasDirectRoute);
      route.seatConfidence = confidence;
      route.category = category;
      route.reason = reason;
    });

    // Sort by departure time (earliest first)
    foundRoutes.sort((a, b) => {
      return a.sourceStation.departure.localeCompare(b.sourceStation.departure);
    });

    // Limit layover routes to top 10 best options
    const direct = foundRoutes.filter(r => r.type === 'direct');
    const layover = foundRoutes.filter(r => r.type === 'layover').slice(0, 10);
    
    return [...direct, ...layover];
  };

  const parseDuration = (duration: string): number => {
    const hourMatch = duration.match(/(\d+)h/);
    const minMatch = duration.match(/(\d+)m/);
    return (hourMatch ? parseInt(hourMatch[1]) * 60 : 0) + (minMatch ? parseInt(minMatch[1]) : 0);
  };

  // Find same-train split options (e.g., seat available in segment)
  const findSameTrainSplits = (routesData: TrainRoutes, sourceStationName: string, destinationStationName: string): RouteResult[] => {
    const splits: RouteResult[] = [];
    
    Object.entries(routesData).forEach(([trainId, train]) => {
      const sourceIndex = train.route.findIndex(station => station.station_name === sourceStationName);
      const destIndex = train.route.findIndex(station => station.station_name === destinationStationName);
      
      if (sourceIndex !== -1 && destIndex !== -1 && sourceIndex < destIndex) {
        // Find potential split points (major junctions) between source and destination
        for (let i = sourceIndex + 1; i < destIndex; i++) {
          const splitStation = train.route[i];
          if (majorJunctions.includes(splitStation.station_code)) {
            const segment1Distance = splitStation.distance - train.route[sourceIndex].distance;
            const segment2Distance = train.route[destIndex].distance - splitStation.distance;
            const totalDistance = segment1Distance + segment2Distance;
            
            splits.push({
              trainId: `${trainId}-split`,
              trainName: `${train.train_name} (Split at ${splitStation.station_name})`,
              sourceStation: train.route[sourceIndex],
              destinationStation: train.route[destIndex],
              duration: calculateDuration(train.route[sourceIndex].departure, train.route[destIndex].arrival),
              distance: totalDistance,
              type: 'layover',
              seatConfidence: 0,
              category: 'same-train-segment',
              reason: '',
              segments: [
                {
                  trainId,
                  trainName: train.train_name,
                  from: train.route[sourceIndex].station_name,
                  to: splitStation.station_name,
                  departure: train.route[sourceIndex].departure,
                  arrival: splitStation.arrival,
                  distance: segment1Distance,
                  seatAvailability: 'high'
                },
                {
                  trainId,
                  trainName: train.train_name,
                  from: splitStation.station_name,
                  to: train.route[destIndex].station_name,
                  departure: splitStation.departure,
                  arrival: train.route[destIndex].arrival,
                  distance: segment2Distance,
                  seatAvailability: 'high'
                }
              ],
              layoverStation: splitStation.station_name,
              layoverDuration: calculateDuration(splitStation.arrival, splitStation.departure)
            });
          }
        }
      }
    });
    
    return splits;
  };

  const calculateDuration = (departure: string, arrival: string) => {
    const [depHour, depMin] = departure.split(':').map(Number);
    const [arrHour, arrMin] = arrival.split(':').map(Number);
    
    let depMinutes = depHour * 60 + depMin;
    let arrMinutes = arrHour * 60 + arrMin;
    
    // Handle next day arrival
    if (arrMinutes < depMinutes) {
      arrMinutes += 24 * 60;
    }
    
    const durationMinutes = arrMinutes - depMinutes;
    const hours = Math.floor(durationMinutes / 60);
    const minutes = durationMinutes % 60;
    
    return `${hours}h ${minutes}m`;
  };

  // Check if intermediate station is geographically between source and destination
  const isStationBetween = (
    routesData: TrainRoutes,
    sourceStation: string,
    intermediateStation: string,
    destinationStation: string
  ): boolean => {
    // Find a train that has all three stations
    for (const train of Object.values(routesData)) {
      const sourceIdx = train.route.findIndex(s => s.station_name === sourceStation);
      const intermediateIdx = train.route.findIndex(s => s.station_name === intermediateStation);
      const destIdx = train.route.findIndex(s => s.station_name === destinationStation);
      
      // If all three stations exist in this train's route and intermediate is between source and dest
      if (sourceIdx !== -1 && intermediateIdx !== -1 && destIdx !== -1) {
        if (sourceIdx < intermediateIdx && intermediateIdx < destIdx) {
          return true;
        }
      }
    }
    return false;
  };

  const findLayoverRoutes = (routesData: TrainRoutes, sourceStationName: string, destinationStationName: string): RouteResult[] => {
    const layoverRoutes: RouteResult[] = [];

    // Check if there's a direct train first
    let hasDirectTrain = false;
    Object.entries(routesData).forEach(([trainId, train]) => {
      const sourceIndex = train.route.findIndex(station => station.station_name === sourceStationName);
      const destIndex = train.route.findIndex(station => station.station_name === destinationStationName);
      if (sourceIndex !== -1 && destIndex !== -1 && sourceIndex < destIndex) {
        hasDirectTrain = true;
      }
    });

    // Only search for layover routes if NO direct train exists (efficiency optimization)
    if (hasDirectTrain) {
      return layoverRoutes;
    }

    // Find all stations reachable from source and all stations that can reach destination
    const stationsFromSource = new Set<string>();
    const stationsToDestination = new Set<string>();
    
    Object.entries(routesData).forEach(([trainId, train]) => {
      const sourceIndex = train.route.findIndex(station => station.station_name === sourceStationName);
      const destIndex = train.route.findIndex(station => station.station_name === destinationStationName);
      
      // Collect all stations reachable from source
      if (sourceIndex !== -1) {
        for (let i = sourceIndex + 1; i < train.route.length; i++) {
          stationsFromSource.add(train.route[i].station_name);
        }
      }
      
      // Collect all stations that can reach destination
      if (destIndex !== -1) {
        for (let i = 0; i < destIndex; i++) {
          stationsToDestination.add(train.route[i].station_name);
        }
      }
    });

    // Find common stations that can act as intermediate junctions
    const intermediateStations = new Set<string>();
    stationsFromSource.forEach(station => {
      if (stationsToDestination.has(station) && station !== destinationStationName) {
        intermediateStations.add(station);
      }
    });

    // For each intermediate station, check if we can reach destination
    intermediateStations.forEach(intermediateStation => {
      if (intermediateStation === destinationStationName) return;

      // Verify the intermediate station is truly between source and destination
      if (!isStationBetween(routesData, sourceStationName, intermediateStation, destinationStationName)) {
        return;
      }

      // Find first leg: source to intermediate
      const firstLegRoutes: Array<{
        trainId: string;
        trainName: string;
        sourceStation: Station;
        destinationStation: Station;
      }> = [];

      Object.entries(routesData).forEach(([trainId, train]) => {
        const sourceIndex = train.route.findIndex(station => station.station_name === sourceStationName);
        const intermediateIndex = train.route.findIndex(station => station.station_name === intermediateStation);

        if (sourceIndex !== -1 && intermediateIndex !== -1 && sourceIndex < intermediateIndex) {
          firstLegRoutes.push({
            trainId,
            trainName: train.train_name,
            sourceStation: train.route[sourceIndex],
            destinationStation: train.route[intermediateIndex]
          });
        }
      });

      // Find second leg: intermediate to destination (only different trains for cross-train layover)
      firstLegRoutes.forEach(firstLeg => {
        Object.entries(routesData).forEach(([trainId, train]) => {
          // Only consider different trains for cross-train layover
          if (trainId === firstLeg.trainId) return;
          
          const intermediateIndex = train.route.findIndex(station => station.station_name === intermediateStation);
          const destIndex = train.route.findIndex(station => station.station_name === destinationStationName);

          if (intermediateIndex !== -1 && destIndex !== -1 && intermediateIndex < destIndex) {
            const secondLegStart = train.route[intermediateIndex];
            const secondLegEnd = train.route[destIndex];

            // Check if layover time is reasonable (30 min to 4 hours)
            const arrivalTime = firstLeg.destinationStation.arrival;
            const departureTime = secondLegStart.departure;
            
            const layoverMinutes = calculateLayoverMinutes(arrivalTime, departureTime);
            
            if (layoverMinutes >= 30 && layoverMinutes <= 240) { // 30 min to 4 hours
              const totalDuration = calculateTotalDuration(
                firstLeg.sourceStation.departure,
                secondLegEnd.arrival
              );

              const segment1Distance = firstLeg.destinationStation.distance - firstLeg.sourceStation.distance;
              const segment2Distance = secondLegEnd.distance - secondLegStart.distance;
              const totalDistance = segment1Distance + segment2Distance;

              layoverRoutes.push({
                trainId: `${firstLeg.trainId}-${trainId}`,
                trainName: `${firstLeg.trainName} → ${train.train_name}`,
                sourceStation: firstLeg.sourceStation,
                destinationStation: secondLegEnd,
                duration: totalDuration,
                distance: totalDistance,
                type: 'layover',
                seatConfidence: 0, // Will be calculated later
                category: 'cross-train-layover',
                reason: '',
                segments: [
                  {
                    trainId: firstLeg.trainId,
                    trainName: firstLeg.trainName,
                    from: firstLeg.sourceStation.station_name,
                    to: firstLeg.destinationStation.station_name,
                    departure: firstLeg.sourceStation.departure,
                    arrival: firstLeg.destinationStation.arrival,
                    distance: segment1Distance,
                    seatAvailability: 'high'
                  },
                  {
                    trainId: trainId,
                    trainName: train.train_name,
                    from: secondLegStart.station_name,
                    to: secondLegEnd.station_name,
                    departure: secondLegStart.departure,
                    arrival: secondLegEnd.arrival,
                    distance: segment2Distance,
                    seatAvailability: 'high'
                  }
                ],
                layoverStation: intermediateStation,
                layoverDuration: `${Math.floor(layoverMinutes / 60)}h ${layoverMinutes % 60}m`
              });
            }
          }
        });
      });
    });

    return layoverRoutes;
  };

  const calculateLayoverMinutes = (arrivalTime: string, departureTime: string) => {
    const [arrHour, arrMin] = arrivalTime.split(':').map(Number);
    const [depHour, depMin] = departureTime.split(':').map(Number);
    
    let arrMinutes = arrHour * 60 + arrMin;
    let depMinutes = depHour * 60 + depMin;
    
    // Handle next day departure
    if (depMinutes < arrMinutes) {
      depMinutes += 24 * 60;
    }
    
    return depMinutes - arrMinutes;
  };

  const calculateTotalDuration = (startTime: string, endTime: string) => {
    const [startHour, startMin] = startTime.split(':').map(Number);
    const [endHour, endMin] = endTime.split(':').map(Number);
    
    let startMinutes = startHour * 60 + startMin;
    let endMinutes = endHour * 60 + endMin;
    
    // Handle next day arrival
    if (endMinutes < startMinutes) {
      endMinutes += 24 * 60;
    }
    
    const totalMinutes = endMinutes - startMinutes;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    
    return `${hours}h ${minutes}m`;
  };

  return {
    loading,
    error,
    findRoutes
  };
};
